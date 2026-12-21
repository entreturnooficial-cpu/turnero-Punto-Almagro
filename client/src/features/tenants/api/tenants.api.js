import { api } from '../../../shared/api/client.js';

export const tenantsApi = {
  list: (status) => api.get('/users', { query: { status } }).then((r) => r.users),
  setStatus: (id, status) => api.patch(`/users/${id}/status`, { status }).then((r) => r.user),
  summary: (id) => api.get(`/users/${id}/summary`),
  updateProfile: (id, patch) => api.patch(`/users/${id}/profile`, patch).then((r) => r.user),
  /** Nombre y domicilio fiscal de una CUIT, del padrón de ARCA. */
  arcaLookup: (cuit) => api.post('/invoices/padron', { cuit }),
  categories: () => api.get('/catalog/categories').then((r) => r.categories),
};
