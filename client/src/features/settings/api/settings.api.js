import { api } from '../../../shared/api/client.js';

export const settingsApi = {
  get: () => api.get('/settings').then((r) => r.settings),
};

export const adminSettingsApi = {
  holidays: () => api.get('/settings/holidays'),
  update: (patch) => api.patch('/settings', patch).then((r) => r.settings),
};
