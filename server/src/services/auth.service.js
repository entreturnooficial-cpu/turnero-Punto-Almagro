import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { AppError, badRequest, conflict, unauthorized } from '../handlers/errors/custom-error.js';
import { legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { normalizeCuit } from '../utils/cuit.util.js';
import * as T from '../utils/mail-templates.util.js';

const BCRYPT_ROUNDS = 12;
const RESET_TTL_MS = 60 * 60 * 1000;
const EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
// Hash de relleno: si el mail no existe se compara igual, así la respuesta tarda lo mismo.
const DUMMY_HASH = bcrypt.hashSync('relleno-para-igualar-tiempos', BCRYPT_ROUNDS);

export const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function createAuthService({ env, logger, notifier, settingsService }) {
  /**
   * Pedir acceso: crea la cuenta (pendiente de aprobación) pero no entra hasta confirmar el mail.
   * Si el mail ya tiene cuenta responde lo mismo y no manda nada: así nadie averigua quién tiene cuenta. Si la había
   * pedido y nunca confirmó el mail, sale otro link que se lo explica. Lo que escribió la primera vez no cambia: si no,
   * cualquiera que sepa el mail le podía poner su contraseña antes de que lo confirme.
   * Guarda la constancia de que aceptó el aviso de datos personales (Ley 25.326).
   */
  async function register(data, meta = {}) {
    const privacy = await settingsService.privacy();
    if (data.privacyVersion !== privacy.version) {
      throw conflict('El aviso de datos personales cambió recién. Leelo de nuevo y aceptalo.');
    }
    const before = await userDao.findByEmail(data.email);
    if (before) {
      if (before.emailVerified === false && before.status === 'pendiente')
        await sendLink(before, { again: true });
      return { pending: true, email: data.email };
    }
    const token = crypto.randomBytes(32).toString('base64url');
    let user;
    try {
      user = await userDao.create({
        role: 'tenant',
        status: 'pendiente',
        email: data.email,
        emailVerified: false,
        name: data.name,
        phone: data.phone,
        profession: data.profession,
        cuit: normalizeCuit(data.cuit),
        ivaCondition: data.ivaCondition,
        emailTokenHash: sha256(token),
        emailTokenExpires: new Date(Date.now() + EMAIL_TTL_MS),
        passwordHash: await hashPassword(data.password),
      });
    } catch (err) {
      if (err?.code === 11000) return { pending: true, email: data.email };
      throw err;
    }
    await legalDao.addConsent({ user: user._id, version: privacy.version, textHash: privacy.hash, ...meta });
    await notifier.notify(user, ...T.confirmarMail(user, `${env.CLIENT_URL}/confirmar?token=${token}`));
    return { pending: true, email: data.email };
  }

  /** El mail quedó confirmado: se le avisa a la administración, salvo que ya haya resuelto la solicitud. */
  async function verified(user) {
    const updated = await userDao.markEmailVerified(user._id);
    if (updated.status === 'pendiente') {
      await notifier.notify(updated, ...T.registroRecibido(updated));
      await notifier.notifyAdmins(...T.nuevaSolicitud(updated));
    }
    return updated;
  }

  /** El link del mail: confirma la cuenta y deja entrar. Si ya estaba confirmada (lo tocó dos veces), se lo dice. */
  async function confirmEmail({ token }) {
    const hash = sha256(token);
    const user = await userDao.findByValidEmailToken(hash, new Date());
    if (user) return verified(user);
    if (await userDao.existsConfirmedWith(hash))
      throw new AppError(
        409,
        'ALREADY_CONFIRMED',
        'Tu mail ya está confirmado. Ingresá con tu mail y tu contraseña.',
      );
    throw badRequest('El link para confirmar el mail venció o ya se usó. Pedí otro desde Ingresar.');
  }

  /** Otro link para confirmar el mail (el anterior deja de servir). again: porque volvió a pedir acceso. */
  async function sendLink(user, { again = false } = {}) {
    const token = crypto.randomBytes(32).toString('base64url');
    await userDao.setEmailToken(user._id, sha256(token), new Date(Date.now() + EMAIL_TTL_MS));
    await notifier.notify(
      user,
      ...T.confirmarMail(user, `${env.CLIENT_URL}/confirmar?token=${token}`, { again }),
    );
  }

  /** "Mandarlo de nuevo". Responde lo mismo exista o no la cuenta. */
  async function resendConfirmation({ email }) {
    const user = await userDao.findByEmail(email);
    if (user?.emailVerified === false) await sendLink(user);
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

  /** Siempre responde igual, exista o no el mail, para no revelar quién tiene cuenta. */
  async function forgotPassword({ email }) {
    const user = await userDao.findByEmail(email);
    if (!user) return;
    const token = crypto.randomBytes(32).toString('base64url');
    await userDao.setResetToken(user._id, sha256(token), new Date(Date.now() + RESET_TTL_MS));
    const link = `${env.CLIENT_URL}/restablecer?token=${token}`;
    await notifier.notify(user, ...T.restablecerClave(user, link));
  }

  async function resetPassword({ token, password }) {
    const found = await userDao.findByValidResetToken(sha256(token), new Date());
    if (!found) {
      throw badRequest('El link para restablecer la contraseña no es válido o ya venció. Pedí uno nuevo.');
    }
    const user = await userDao.resetPassword(found._id, await hashPassword(password));
    await notifier.notify(user, ...T.claveCambiada(user));
    // Usó un link que le llegó al mail: eso también lo confirma. Si no, entraba una vez y nunca más.
    if (user.emailVerified === false) await verified(user);
    return user;
  }

  /** La profesional cambia su teléfono o su domicilio fiscal. */
  const updateProfile = (user, patch) => userDao.updateProfile(user._id, patch);

  /**
   * Cambiar la contraseña sabiendo la de ahora. Cierra las otras sesiones; esta sigue con la cookie nueva. Se guarda solo si
   * la de ahora sigue siendo la que se comparó: entre medio la pudo haber cambiado desde otro lado.
   */
  async function changePassword({ _id }, { current, password }) {
    const wrong = badRequest('La contraseña actual no es esa.');
    const { passwordHash } = await userDao.findByIdWithPassword(_id);
    if (!(await bcrypt.compare(current, passwordHash))) throw wrong;
    if (password === current) throw badRequest('La contraseña nueva tiene que ser distinta de la actual.');
    const user = await userDao.changePassword(_id, passwordHash, await hashPassword(password));
    if (!user) throw wrong;
    // No se espera al mail: hasta que llega la respuesta, este navegador sigue con la cookie de antes, que ya no vale.
    notifier
      .notify(user, ...T.claveCambiada(user))
      .catch((err) => logger.error({ err }, 'No se pudo avisar que cambió la contraseña'));
    return user;
  }

  return {
    register,
    confirmEmail,
    resendConfirmation,
    acceptPrivacy,
    login,
    forgotPassword,
    resetPassword,
    updateProfile,
    changePassword,
  };
}
