import { notificationDao } from '../DAO/mongo/notification-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { currentSite } from '../utils/site-context.util.js';
import { hideLinkTokens } from '../utils/link-tokens.util.js';

/**
 * Avisa a un usuario dentro de la app y por mail (igual que notify() de la demo).
 * Cada mail queda registrado (también los simulados y los que fallan).
 */
export function createNotificationsService({ mailer, logger, sitesService }) {
  async function notify(user, subject, body, look) {
    const u = user?.email ? user : await userDao.findById(user);
    if (!u) return;
    await notificationDao.create(u._id, subject);
    // El mail sale con el nombre, el logo y la dirección del consultorio.
    const site = currentSite();
    const result = await mailer.send({
      to: u.email,
      subject,
      text: body,
      look,
      fromName: site?.name,
      ...(site && { place: sitesService.publicInfo(site) }),
    });
    await notificationDao
      .logEmail({
        user: u._id,
        to: u.email,
        subject,
        // Si el mail salió de verdad, el registro no guarda los códigos de sus enlaces: lo ve la administración y
        // con uno se entra a la cuenta de esa persona. Los simulados sí: en la compu son la forma de seguirlos.
        body: result.provider === 'resend' ? hideLinkTokens(body) : body,
        provider: result.provider,
        status: result.ok ? 'enviado' : 'error',
        error: result.error,
      })
      .catch((err) => logger.error({ err }, 'No se pudo registrar el mail'));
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
