import { api } from '../../../shared/api/client.js';

export const settingsApi = {
  get: () => api.get('/settings').then((r) => r.settings),
};

export const adminSettingsApi = {
  holidays: () => api.get('/settings/holidays'),
  updateSite: (patch) => api.patch('/site', patch),
  uploadCover: (file) => {
    const form = new FormData();
    form.append('file', file);
    return api.upload('/site/cover', form);
  },
  removeCover: () => api.delete('/site/cover'),
  update: (patch) => api.patch('/settings', patch).then((r) => r.settings),
};
