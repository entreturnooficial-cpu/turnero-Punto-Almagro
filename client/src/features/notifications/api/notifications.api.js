import { api } from '../../../shared/api/client.js';

export const notificationsApi = {
  /** { notifications: [{ id, text, read, createdAt, link: { label, path } }], unread }. Los de antes no tienen link. */
  inbox: () => api.get('/notifications'),
  /** until: la hora del último que se mostró; los que llegaron después siguen sin leer. */
  markRead: (until) => api.post('/notifications/read', { until }),
  /** Mails que mandó el sistema (solo la administradora). */
  emails: (userId) => api.get('/notifications/emails', { query: { userId } }).then((r) => r.emails),
};
