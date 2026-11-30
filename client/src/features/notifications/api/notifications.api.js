import { api } from '../../../shared/api/client.js';

export const notificationsApi = {
  /** { notifications: [{ id, text, read, createdAt }], unread } */
  inbox: () => api.get('/notifications'),
  markAllRead: () => api.post('/notifications/read'),
  /** Mails que mandó el sistema (solo la administradora). */
  emails: (userId) => api.get('/notifications/emails', { query: { userId } }).then((r) => r.emails),
};
