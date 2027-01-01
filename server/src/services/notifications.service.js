import { notificationDao } from '../DAO/mongo/notification-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';

const HOUR_MS = 3600_000;

/**
 * Avisa a un usuario dentro de la app y por mail (igual que notify() de la demo).
 * Cada mail queda registrado (también los simulados y los que fallan). notify dice si el mail salió.
 */
export function createNotificationsService({ mailer, logger, brandingService }) {
  /** again: puede ser otro intento, porque el mail no había salido. En la campanita queda una sola vez. */
  async function notify(user, subject, body, look, { again = false } = {}) {
    const u = user?.email ? user : await userDao.findById(user);
    if (!u) return false;
    const since = new Date(Date.now() - 12 * HOUR_MS);
    if (!again || !(await notificationDao.existsSince(u._id, subject, since)))
      await notificationDao.create(u._id, subject);
    // Si no se pudo averiguar el logo propio, el mail sale igual, con el de siempre.
    const logo = await brandingService.mailLogo().catch(() => null);
    const result = await mailer.send({ to: u.email, subject, text: body, look, ...(logo && { logo }) });
    await notificationDao
      .logEmail({
        user: u._id,
        to: u.email,
        subject,
        body: body.replace(/([?&]token=)[\w-]+/g, '$1…'), // el link para entrar a esa cuenta no queda a la vista
        provider: result.provider,
        status: result.ok ? 'enviado' : 'error',
        error: result.error,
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

  const markAllRead = (user) => notificationDao.markAllRead(user._id);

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
      at: m.createdAt,
    }));
  }

  return { notify, notifyAdmins, inbox, markAllRead, emails };
}
