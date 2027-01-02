import { Notification } from './models/notification.model.js';
import { EmailLog } from './models/email-log.model.js';

/** Avisos de la campanita y registro de mails enviados. */
class NotificationMongoDao {
  /** link: a dónde lleva, { label, path }, o null. */
  create(userId, text, link = null) {
    return Notification.create({ user: userId, text, ...(link && { link }) });
  }

  existsSince(userId, text, since) {
    return Notification.exists({ user: userId, text, createdAt: { $gte: since } });
  }

  findByUser(userId, limit = 50) {
    return Notification.find({ user: userId }).sort({ createdAt: -1 }).limit(limit);
  }

  countUnread(userId) {
    return Notification.countDocuments({ user: userId, read: false });
  }

  /** until: hasta el de qué hora (sin eso, todos). */
  markRead(userId, until) {
    const shown = until && { createdAt: { $lte: until } };
    return Notification.updateMany({ user: userId, read: false, ...shown }, { read: true });
  }

  logEmail(data) {
    return EmailLog.create(data);
  }

  findEmails({ userId } = {}, limit = 100) {
    return EmailLog.find(userId ? { user: userId } : {})
      .sort({ createdAt: -1 })
      .limit(limit);
  }
}

export const notificationDao = new NotificationMongoDao();
