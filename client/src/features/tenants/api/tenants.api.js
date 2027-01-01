import { api } from '../../../shared/api/client.js';

export const tenantsApi = {
  list: (status) => api.get('/users', { query: { status } }).then((r) => r.users),
  /** { user, mailed }: la cuenta como quedó, y si salió el mail que le avisa. */
  setStatus: (id, status) => api.patch(`/users/${id}/status`, { status }),
  summary: (id) => api.get(`/users/${id}/summary`),
  updateProfile: (id, patch) => api.patch(`/users/${id}/profile`, patch).then((r) => r.user),
  /** Nombre y domicilio fiscal de una CUIT, del padrón de ARCA. */
  arcaLookup: (cuit) => api.post('/invoices/padron', { cuit }),
};
