import { api } from '../../../shared/api/client.js';

/** Categorías de profesional (precio por hora), máquinas y fotos. Solo la administradora edita. */
export const catalogApi = {
  categories: () => api.get('/catalog/categories').then((r) => r.categories),
  createCategory: (body) => api.post('/catalog/categories', body).then((r) => r.category),
  updateCategory: (id, patch) => api.patch(`/catalog/categories/${id}`, patch).then((r) => r.category),
  machines: () => api.get('/catalog/machines').then((r) => r.machines),
  createMachine: (body) => api.post('/catalog/machines', body).then((r) => r.machine),
  updateMachine: (id, patch) => api.patch(`/catalog/machines/${id}`, patch).then((r) => r.machine),
  /** Fotos de un box o una máquina (kind: 'boxes' o 'machines'). Contestan el box o la máquina como quedó. */
  addPhoto: (kind, id, file) => {
    const form = new FormData();
    form.append('file', file);
    return api.upload(`/catalog/${kind}/${id}/photos`, form).then((r) => r.item);
  },
  makeFirst: (kind, id, photo) =>
    api.post(`/catalog/${kind}/${id}/photos/${photo}/first`).then((r) => r.item),
  removePhoto: (kind, id, photo) => api.delete(`/catalog/${kind}/${id}/photos/${photo}`).then((r) => r.item),
};
