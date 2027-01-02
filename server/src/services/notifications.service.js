import { notificationDao } from '../DAO/mongo/notification-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { waLink } from '../utils/whatsapp.util.js';

const HOUR_MS = 3600_000;

/** El link para entrar a una cuenta (confirmar el mail, elegir otra contraseña): no tiene que verlo nadie más. */
const ACCESS_LINK = /([?&]token=)[\w-]+/g;

/**
 * A dónde lleva el aviso de la campanita: a la misma pantalla que el botón del mail, { label, path }. null si no tiene
 * botón, si es de otra página o si trae la llave de una cuenta (token): el aviso queda guardado, y esa va solo en el mail.
 */
function linkOf(button, clientUrl) {
  if (!button) return null;
  const { origin, pathname, search, searchParams } = new URL(button.url ?? button.path, clientUrl);
  if (origin !== new URL(clientUrl).origin || searchParams.has('token')) return null;
  return { label: button.label, path: pathname + search };
}

/**
 * Cómo le contesta a la administradora quien recibe un mail: { email, whatsapp (el link, que ya dice quién es y de qué mail
 * habla) }. null si no cargó ninguno, o si el mail es para ella.
 */
function replyFor(user, subject, { email, whatsapp } = {}) {
  if (user.role === 'admin' || !(email || whatsapp)) return null;
  const text = `Hola, soy ${user.name}. Te escribo por el mail «${subject}».`;
  return { email, whatsapp: whatsapp && waLink(whatsapp, text) };
}

/**
 * Avisa a un usuario dentro de la app y por mail (igual que notify() de la demo).
 * Cada mail queda registrado (también los simulados y los que fallan). notify dice si el mail salió.
 */
export function createNotificationsService({ env, mailer, logger, brandingService }) {
  /**
   * again: puede ser otro intento, porque el mail no había salido. En la campanita queda una sola vez.
   * files: lo que va adjunto en el mail, [{ name, content: Buffer }].
   */
  async function notify(user, subject, body, look, { again = false, files = [] } = {}) {
    const u = user?.email ? user : await userDao.findById(user);
    if (!u) return false;
    const since = new Date(Date.now() - 12 * HOUR_MS);
    if (!again || !(await notificationDao.existsSince(u._id, subject, since)))
      await notificationDao.create(u._id, subject, linkOf(look?.button, env.CLIENT_URL));
    // Si no se pudo averiguar lo propio, el mail sale igual, con el logo de siempre.
    const { logo, contact } = await brandingService.forMails().catch(() => ({}));
    const logged = body.replace(ACCESS_LINK, '$1…');
    // Una respuesta lleva citado el mail entero: el que trae ese link no se ofrece contestarlo, solo el WhatsApp.
    const reply = replyFor(u, subject, logged === body ? contact : { ...contact, email: '' });
    const mail = {
      to: u.email,
      subject,
      text: body,
      look,
      ...(logo && { logo }),
      ...(reply && { reply }),
      ...(files.length > 0 && { files }),
    };
    const result = await mailer.send(mail);
    await notificationDao
      .logEmail({
        user: u._id,
        to: u.email,
        subject,
        body: logged,
        provider: result.provider,
        status: result.ok ? 'enviado' : 'error',
        error: result.error,
        ...(files.length > 0 && { files: files.map((f) => f.name) }),
      })
      .catch((err) => logger.error({ err }, 'No se pudo registrar el mail'));
    return result.ok;
  }

  /**
   * Avisos de la administración: le llegan a la dueña (y a cualquier administradora que no sea de soporte).
   * Las cuentas de soporte de Entreturno solo los reciben si no hay ninguna otra, así no se pierde ninguno.
   */
  async function notifyAdmins(subject, body, look) {
    const admins = await userDao.findAdmins();
    const owners = admins.filter((a) => !a.support);
    const to = owners.length ? owners : admins;
    await Promise.all(to.map((a) => notify(a, subject, body, look)));
  }

  /** La campanita: últimos avisos y cuántos sin leer. */
  async function inbox(user) {
    const [notifications, unread] = await Promise.all([
      notificationDao.findByUser(user._id),
      notificationDao.countUnread(user._id),
    ]);
    return { notifications, unread };
  }

  const markRead = (user, until) => notificationDao.markRead(user._id, until);

  /** Mails enviados (la "bandeja" de la demo). */
  async function emails({ userId } = {}) {
    const list = await notificationDao.findEmails({ userId });
    return list.map((m) => ({
      id: String(m._id),
      to: m.to,
      subject: m.subject,
      body: m.body,
      status: m.status,
      provider: m.provider,
      files: m.files,
      at: m.createdAt,
    }));
  }

  return { notify, notifyAdmins, inbox, markRead, emails };
}
