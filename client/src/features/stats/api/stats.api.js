import { api } from '../../../shared/api/client.js';

export const statsApi = {
  summary: () => api.get('/stats'),
  reminders: () => api.post('/stats/reminders').then((r) => r.sent),
};
