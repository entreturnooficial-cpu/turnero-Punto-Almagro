import { mpAccountDao } from '../DAO/mongo/mp-account-mongo.dao.js';
import { decrypt, encrypt, parseKey, randomToken, sha256Base64Url } from '../utils/crypto.util.js';
import { AppError, badRequest, conflict } from '../handlers/errors/custom-error.js';
import * as T from '../utils/mail-templates.util.js';
import { runUnscoped } from '../utils/site-context.util.js';

const DAY_MS = 24 * 60 * 60 * 1000;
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
export function createMpAccountService({
  env,
  logger,
  clock,
  notifier,
  oauth,
  factory,
  fixed,
  sitesService,
}) {
  const key = parseKey(env.MP_TOKEN_KEY);
  const oauthReady = env.features.mpOAuth && Boolean(key);
  const canSimulate = !env.isProd && !oauthReady;
  const redirectUri = () =>
    env.MP_REDIRECT_URI ?? `${env.PUBLIC_API_URL ?? env.CLIENT_URL}/api/payments/mp/oauth/return`;
  let envClient;
  const cached = new Map(); // por consultorio: un cliente por pase, no uno por pedido

  const view = (acc) => ({
    mode: oauthReady ? 'oauth' : env.MP_ACCESS_TOKEN ? 'token_servidor' : 'simulado',
    canConnect: oauthReady || canSimulate,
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
    if (otherAccount && (await openCheckouts())) {
      throw conflict('Hay pagos en curso con la cuenta anterior. Esperá unos minutos y volvé a conectar.');
    }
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

  const openCheckouts = () =>
    mpAccountDao.countRecentOpenCheckouts(new Date(clock().getTime() - 60 * 60 * 1000));

  async function disconnect() {
    if (await openCheckouts()) {
      throw conflict('Hay pagos en curso con esta cuenta. Esperá unos minutos y probá de nuevo.');
    }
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
    if (acc?.simulated) {
      if (!canSimulate) throw mpUnavailable();
      return null;
    }
    if (acc?.status === 'caida') throw mpUnavailable();
    if (acc?.status === 'conectada') {
      if (!oauthReady) throw mpUnavailable();
      const fresh =
        acc.expiresAt && acc.expiresAt.getTime() - clock().getTime() < URGENT_MS ? await refresh(acc) : acc;
      const token = decrypt(fresh.accessToken, key);
      const siteKey = String(fresh.site);
      if (cached.get(siteKey)?.token !== token) {
        cached.set(siteKey, { token, client: Object.assign(factory(token), { accountId: fresh.mpUserId }) });
      }
      return cached.get(siteKey).client;
    }
    if (env.MP_ACCESS_TOKEN) {
      envClient ??= Object.assign(factory(env.MP_ACCESS_TOKEN), { accountId: 'env' });
      return envClient;
    }
    if (env.isProd) throw mpUnavailable();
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

  /** De qué consultorio es un pedido de conexión (la vuelta de Mercado Pago no trae dirección de consultorio). */
  async function siteOfState(state) {
    if (typeof state !== 'string' || !state) return null;
    const saved = await runUnscoped(() => mpAccountDao.peekState(state, clock()));
    const site = saved ? await sitesService.findById(saved.site) : null;
    return site?.active ? site : null;
  }

  /** De qué consultorio es una cuenta de Mercado Pago conectada (para los avisos de pago). */
  async function siteOfMpUser(mpUserId) {
    const accounts = await runUnscoped(() => mpAccountDao.findByMpUser(mpUserId));
    if (accounts.length !== 1) return null; // ninguna, o la misma cuenta en dos consultorios: no se adivina
    const site = await sitesService.findById(accounts[0].site);
    return site?.active ? site : null;
  }

  return {
    status,
    startConnect,
    finishConnect,
    disconnect,
    client,
    refreshIfNeeded,
    siteOfState,
    siteOfMpUser,
  };
}
