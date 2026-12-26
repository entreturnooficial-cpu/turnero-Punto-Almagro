import { api } from '../../../shared/api/client.js';

export const settingsApi = {
  get: () => api.get('/settings').then((r) => r.settings),
};

export const adminSettingsApi = {
  holidays: () => api.get('/settings/holidays'),
  updateColor: (color) => api.patch('/branding', { color }),
  /** kind: 'cover' (la foto de la entrada) o 'logo'. */
  uploadImage: (kind, file) => {
    const form = new FormData();
    form.append('file', file);
    return api.upload(`/branding/${kind}`, form);
  },
  removeImage: (kind) => api.delete(`/branding/${kind}`),
  update: (patch) => api.patch('/settings', patch).then((r) => r.settings),
};
