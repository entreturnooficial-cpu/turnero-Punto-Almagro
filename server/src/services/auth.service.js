import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { AppError, badRequest, conflict, unauthorized } from '../handlers/errors/custom-error.js';
import { catalogDao, legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { normalizeCuit } from '../utils/cuit.util.js';
import { readEntry } from '../utils/session.util.js';
import { currentSiteId } from '../utils/site-context.util.js';
import * as T from '../utils/mail-templates.util.js';

const BCRYPT_ROUNDS = 12;
const RESET_TTL_MS = 60 * 60 * 1000;
const EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
// Hash de relleno: si el mail no existe se compara igual, así la respuesta tarda lo mismo.
export const DUMMY_HASH = bcrypt.hashSync('relleno-para-igualar-tiempos', BCRYPT_ROUNDS);

export const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createAuthService({ env, notifier, settingsService, sitesService }) {
  /**
   * Pedir acceso: crea la cuenta (pendiente de aprobación) pero no entra hasta confirmar el mail.
   * Si el mail ya tiene cuenta responde lo mismo y no manda nada: así nadie averigua quién tiene cuenta.
   * Guarda la constancia de que aceptó el aviso de datos personales (Ley 25.326).
   */
  async function register(data, meta = {}) {
    const privacy = await settingsService.privacy();
    if (data.privacyVersion !== privacy.version) {
      throw conflict('El aviso de datos personales cambió recién. Leelo de nuevo y aceptalo.');
    }
    const { priceByCategory } = await settingsService.get();
    const categories = priceByCategory ? await catalogDao.listCategories() : [];
    if (categories.length && !categories.some((c) => String(c._id) === String(data.category))) {
      throw badRequest('Elegí en qué categoría entrás.');
    }
    if (await userDao.existsByEmail(data.email)) return { pending: true, email: data.email };
    const token = crypto.randomBytes(32).toString('base64url');
    let user;
    try {
      user = await userDao.create({
        role: 'tenant',
        status: 'pendiente',
        name: data.name,
        email: data.email,
        phone: data.phone,
        profession: data.profession,
        category: categories.length ? data.category : undefined,
        cuit: normalizeCuit(data.cuit),
        ivaCondition: data.ivaCondition,
        emailVerified: false,
        emailTokenHash: sha256(token),
        emailTokenExpires: new Date(Date.now() + EMAIL_TTL_MS),
        passwordHash: await hashPassword(data.password),
      });
    } catch (err) {
      if (err?.code === 11000) return { pending: true, email: data.email };
      throw err;
    }
    await legalDao.addConsent({ user: user._id, version: privacy.version, textHash: privacy.hash, ...meta });
    await notifier.notify(
      user,
      ...T.confirmarMail(user, `${sitesService.currentUrl()}/confirmar?token=${token}`),
    );
    return { pending: true, email: data.email };
  }

  /** El link del mail: confirma la cuenta, avisa a la administración y deja entrar. */
  async function confirmEmail({ token }) {
    const user = await userDao.findByValidEmailToken(sha256(token), new Date());
    if (!user)
      throw badRequest('El link para confirmar el mail venció o ya se usó. Pedí otro desde Ingresar.');
    const updated = await userDao.markEmailVerified(user._id);
    await notifier.notify(updated, ...T.registroRecibido(updated));
    await notifier.notifyAdmins(...T.nuevaSolicitud(updated));
    return updated;
  }

  /** "Mandarlo de nuevo". Responde lo mismo exista o no la cuenta. */
  async function resendConfirmation({ email }) {
    const user = await userDao.findByEmail(email);
    if (!user || user.emailVerified !== false) return;
    const token = crypto.randomBytes(32).toString('base64url');
    await userDao.setEmailToken(user._id, sha256(token), new Date(Date.now() + EMAIL_TTL_MS));
    await notifier.notify(
      user,
      ...T.confirmarMail(user, `${sitesService.currentUrl()}/confirmar?token=${token}`),
    );
  }

  /** Aceptar la versión vigente del aviso de datos personales (queda la constancia). */
  async function acceptPrivacy(user, { version, hash }, meta = {}) {
    const privacy = await settingsService.privacy();
    if (version !== privacy.version || hash !== privacy.hash) {
      throw conflict('El aviso de datos personales cambió recién. Leelo de nuevo y aceptalo.');
    }
    await legalDao.addConsent({ user: user._id, version, textHash: hash, ...meta });
    return { version };
  }
  async function login({ email, password }) {
    const user = await userDao.findByEmailWithPassword(email);
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw unauthorized('El mail o la contraseña no son correctos.');
    if (user.emailVerified === false) {
      throw new AppError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Confirmá tu mail para entrar: te mandamos un link cuando pediste acceso.',
      );
    }
    return user;
  }

  /** El pase con el que se llega recién anotado, o desde «Iniciar sesión» de Entreturno: entra sin escribir la contraseña otra vez. */
  async function enterWithPass({ pass }) {
    const found = readEntry(env, pass);
    const user =
      found &&
      String(found.site) === String(currentSiteId()) &&
      (await userDao.findByIdForSession(found.sub));
    if (!user || user.tokenVersion !== found.version)
      throw unauthorized('Este link venció. Entrá con tu mail y tu contraseña.');
    return user;
  }

  /** Siempre responde igual, exista o no el mail, para no revelar quién tiene cuenta. */
  async function forgotPassword({ email }) {
    const user = await userDao.findByEmail(email);
    if (!user) return;
    const token = crypto.randomBytes(32).toString('base64url');
    await userDao.setResetToken(user._id, sha256(token), new Date(Date.now() + RESET_TTL_MS));
    const link = `${sitesService.currentUrl()}/restablecer?token=${token}`;
    await notifier.notify(user, ...T.restablecerClave(user, link));
  }

  async function resetPassword({ token, password }) {
    const found = await userDao.findByValidResetToken(sha256(token), new Date());
    if (!found) {
      throw badRequest('El link para restablecer la contraseña no es válido o ya venció. Pedí uno nuevo.');
    }
    const user = await userDao.resetPassword(found._id, await hashPassword(password));
    await notifier.notify(user, ...T.claveCambiada(user));
    return user;
  }

  return {
    register,
    confirmEmail,
    resendConfirmation,
    acceptPrivacy,
    login,
    enterWithPass,
    forgotPassword,
    resetPassword,
  };
}
