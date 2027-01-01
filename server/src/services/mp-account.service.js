import { mpAccountDao } from '../DAO/mongo/mp-account-mongo.dao.js';
import { decrypt, encrypt, parseKey, randomToken, sha256Base64Url } from '../utils/crypto.util.js';
import { AppError, badRequest, conflict } from '../handlers/errors/custom-error.js';
import { localNow, minToStr } from '../utils/time.util.js';
import * as T from '../utils/mail-templates.util.js';

const MIN_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MIN_MS;
/** Hasta una hora después de abrir el link, alguien puede estar pagando. */
const PAYING_MS = 60 * MIN_MS;
/** El trabajo diario renueva el pase cuando le quedan menos de 30 días (dura 180). */
const REFRESH_BEFORE_MS = 30 * DAY_MS;
/** Al cobrar, si al pase le queda menos de un día, se renueva en el momento. */
const URGENT_MS = DAY_MS;

export const mpUnavailable = () =>
  new AppError(
    409,
    'MP_SIN_CUENTA',
    'El consultorio no puede cobrar con Mercado Pago en este momento. Avisale a la administración.',
  );

/**
 * La cuenta de Mercado Pago del consultorio y con qué se cobra:
 *  1. la cuenta que conectó la administradora (OAuth), si hay;
 *  2. si no, MP_ACCESS_TOKEN (una cuenta fija configurada en el servidor);
 *  3. si no, pagos simulados (solo fuera de producción).
 *
 * fixed: en los tests, un adaptador fijo (o null = simulado) que reemplaza todo esto.
 * oauth: adaptador de OAuth (adapters/mp-oauth.adapter.js). factory(pase) → cliente de cobros.
 */
export function createMpAccountService({ env, logger, clock, notifier, oauth, factory, fixed }) {
  const key = parseKey(env.MP_TOKEN_KEY);
  const oauthReady = env.features.mpOAuth && Boolean(key);
  const canSimulate = !env.isProd && !oauthReady;
  const redirectUri = () =>
    env.MP_REDIRECT_URI ?? `${env.PUBLIC_API_URL ?? env.CLIENT_URL}/api/payments/mp/oauth/callback`;
  let envClient;
  let cached = { token: null, client: null }; // un cliente por pase, no uno por pedido

  /** ¿Se puede cobrar con lo que hay? Si no, nadie puede reservar: client() no deja, y a la administradora se le avisa. */
  function canCharge(acc) {
    if (fixed !== undefined) return true;
    if (acc?.simulated) return canSimulate;
    if (acc) return acc.status === 'conectada' && oauthReady;
    return Boolean(env.MP_ACCESS_TOKEN) || !env.isProd;
  }

  const view = (acc) => ({
    mode: oauthReady ? 'oauth' : env.MP_ACCESS_TOKEN ? 'token_servidor' : 'simulado',
    canConnect: oauthReady || canSimulate,
    canCharge: canCharge(acc),
    status: acc ? acc.status : 'sin_conectar',
    account: acc && {
      name: acc.name,
      email: acc.email || undefined,
      mpUserId: acc.simulated ? undefined : acc.mpUserId,
      simulated: acc.simulated,
      liveMode: acc.liveMode,
      connectedAt: acc.connectedAt,
      expiresAt: acc.expiresAt,
    },
  });

  async function status() {
    return view(await mpAccountDao.get());
  }

  /** Paso 1: la dirección de Mercado Pago a la que va la administradora a autorizar. */
  async function startConnect(admin) {
    const state = randomToken();
    const verifier = randomToken(48);
    await mpAccountDao.createState({ state, verifier, user: admin._id, createdAt: clock() });
    if (oauthReady)
      return {
        url: oauth.authorizeUrl({ state, challenge: sha256Base64Url(verifier), redirectUri: redirectUri() }),
      };
    if (canSimulate) {
      // Sin aplicación de Mercado Pago (desarrollo): se vuelve directo, como si la dueña hubiera autorizado.
      return { url: `${redirectUri()}?code=simulado&state=${encodeURIComponent(state)}` };
    }
    throw new AppError(
      409,
      'MP_SIN_CONFIGURAR',
      'Falta configurar la aplicación de Mercado Pago en el servidor.',
    );
  }

  /** Paso 2: Mercado Pago vuelve con el código; se cambia por los pases y se guardan cifrados. */
  async function finishConnect(admin, { code, state, error }) {
    const saved = state ? await mpAccountDao.takeState(String(state), clock()) : null;
    if (!saved || String(saved.user) !== String(admin._id)) {
      throw badRequest(
        'El pedido para conectar Mercado Pago venció o no es tuyo. Probá de nuevo desde Ajustes.',
      );
    }
    if (error || !code) throw badRequest('No se autorizó la cuenta de Mercado Pago.');

    if (!oauthReady) {
      if (!canSimulate || code !== 'simulado') throw badRequest('No se pudo conectar Mercado Pago.');
      const acc = await mpAccountDao.save({
        status: 'conectada',
        simulated: true,
        mpUserId: 'simulada',
        name: 'Cuenta de prueba (simulada)',
        email: '',
        liveMode: false,
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
        connectedAt: clock(),
      });
      return view(acc);
    }

    const t = await oauth.exchangeCode({
      code: String(code),
      verifier: saved.verifier,
      redirectUri: redirectUri(),
    });
    const who = await oauth
      .whoAmI(t.accessToken)
      .catch(() => ({ mpUserId: t.mpUserId, name: 'Cuenta de Mercado Pago' }));
    const current = await mpAccountDao.get();
    const otherAccount = current && !current.simulated && current.mpUserId !== (who.mpUserId || t.mpUserId);
    const until = otherAccount && (await payingUntil());
    if (until)
      throw conflict(
        `Hace menos de una hora alguien empezó a pagar con la cuenta anterior. Volvé a conectar a las ${until}, si no empieza nadie más.`,
      );
    const acc = await mpAccountDao.save({
      status: 'conectada',
      simulated: false,
      mpUserId: who.mpUserId || t.mpUserId,
      name: who.name,
      email: who.email,
      siteId: who.siteId,
      liveMode: t.liveMode,
      accessToken: encrypt(t.accessToken, key),
      refreshToken: encrypt(t.refreshToken, key),
      expiresAt: new Date(clock().getTime() + t.expiresIn * 1000),
      connectedAt: clock(),
      refreshedAt: clock(),
    });
    logger.info({ mpUserId: acc.mpUserId, liveMode: acc.liveMode }, 'Cuenta de Mercado Pago conectada');
    return view(acc);
  }

  /** Hasta qué hora ("15:43") puede estar pagando el último que abrió un link, o null si no hay nadie. */
  async function payingUntil() {
    const last = await mpAccountDao.lastOpenCheckout(new Date(clock().getTime() - PAYING_MS));
    if (!last) return null;
    // Un minuto más, porque se muestra sin los segundos.
    return minToStr(localNow(new Date(last.createdAt.getTime() + PAYING_MS + MIN_MS)).min);
  }

  async function disconnect() {
    const until = await payingUntil();
    if (until)
      throw conflict(
        `Hace menos de una hora alguien empezó a pagar con esta cuenta. Vas a poder desconectarla a las ${until}, si no empieza nadie más.`,
      );
    await mpAccountDao.remove();
  }

  /** Renueva el pase. Si Mercado Pago lo rechaza, la cuenta queda caída y se avisa a la administración. */
  async function refresh(acc) {
    try {
      const t = await oauth.refresh(decrypt(acc.refreshToken, key));
      const updated = await mpAccountDao.updateTokens(acc.mpUserId, {
        accessToken: encrypt(t.accessToken, key),
        refreshToken: encrypt(t.refreshToken, key),
        expiresAt: new Date(clock().getTime() + t.expiresIn * 1000),
        refreshedAt: clock(),
      });
      return updated ?? acc;
    } catch (err) {
      const definitive = err.status >= 400 && err.status < 500;
      logger.error({ code: err.code, status: err.status }, 'No se pudo renovar el pase de Mercado Pago');
      if (!definitive) throw err; // Mercado Pago no contestó: se reintenta en la próxima vuelta
      if (await mpAccountDao.markDown(acc.mpUserId, err.code)) {
        await notifier.notifyAdmins(...T.mpCuentaCaida());
      }
      throw mpUnavailable();
    }
  }

  /** Cliente de cobros con el que se trabaja ahora (o null = pagos simulados). */
  async function client() {
    if (fixed !== undefined) return fixed;
    const acc = await mpAccountDao.get();
    if (!canCharge(acc)) throw mpUnavailable();
    if (acc?.simulated) return null;
    if (acc) {
      const fresh =
        acc.expiresAt && acc.expiresAt.getTime() - clock().getTime() < URGENT_MS ? await refresh(acc) : acc;
      const token = decrypt(fresh.accessToken, key);
      if (cached.token !== token) {
        cached = { token, client: Object.assign(factory(token), { accountId: fresh.mpUserId }) };
      }
      return cached.client;
    }
    if (env.MP_ACCESS_TOKEN) {
      envClient ??= Object.assign(factory(env.MP_ACCESS_TOKEN), { accountId: 'env' });
      return envClient;
    }
    return null;
  }

  /** Trabajo diario: renueva el pase si le quedan menos de 30 días. */
  async function refreshIfNeeded() {
    if (fixed !== undefined || !oauthReady) return false;
    const acc = await mpAccountDao.get();
    if (!acc || acc.simulated || acc.status !== 'conectada') return false;
    if (acc.expiresAt && acc.expiresAt.getTime() - clock().getTime() > REFRESH_BEFORE_MS) return false;
    await refresh(acc);
    return true;
  }

  return { status, startConnect, finishConnect, disconnect, client, refreshIfNeeded };
}
