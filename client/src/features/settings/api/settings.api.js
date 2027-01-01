import { api } from '../../../shared/api/client.js';

export const settingsApi = {
  get: () => api.get('/settings').then((r) => r.settings),
};

export const adminSettingsApi = {
  holidays: () => api.get('/settings/holidays'),
  updateColor: (color) => api.patch('/branding', { color }),
  /** where: 'logo' o 'covers' (las fotos de la entrada: se suma una). */
  uploadImage: (where, file) => {
    const form = new FormData();
    form.append('file', file);
    return api.upload(`/branding/${where}`, form);
  },
  removeLogo: () => api.delete('/branding/logo'),
  renameCover: ({ id, title }) => api.patch(`/branding/covers/${id}`, { title }),
  makeCoverFirst: (id) => api.post(`/branding/covers/${id}/first`),
  removeCover: (id) => api.delete(`/branding/covers/${id}`),
  update: (patch) => api.patch('/settings', patch).then((r) => r.settings),
  /** Cierra unos días, o cambia unos que ya estaban cerrados (id): { from, to, message }. */
  saveClosure: ({ id, ...closure }) =>
    (id ? api.patch(`/settings/closures/${id}`, closure) : api.post('/settings/closures', closure)).then(
      (r) => r.settings,
    ),
  removeClosure: (id) => api.delete(`/settings/closures/${id}`).then((r) => r.settings),
};
