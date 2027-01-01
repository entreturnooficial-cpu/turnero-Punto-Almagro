import { api } from '../../../shared/api/client.js';

export const statsApi = {
  summary: () => api.get('/stats'),
  /** { sent, failed }: los que salieron y los que no. */
  reminders: () => api.post('/stats/reminders'),
};
