import { Notification } from './models/notification.model.js';
import { EmailLog } from './models/email-log.model.js';

/** Avisos de la campanita y registro de mails enviados. */
class NotificationMongoDao {
  create(userId, text) {
    return Notification.create({ user: userId, text });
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

  markAllRead(userId) {
    return Notification.updateMany({ user: userId, read: false }, { read: true });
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
