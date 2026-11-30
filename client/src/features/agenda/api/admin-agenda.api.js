import { api } from '../../../shared/api/client.js';

/** Bloqueos ("lo uso yo"), horarios publicados y reservas cargadas por la administradora. */
export const adminAgendaApi = {
  /** Devuelve { block, removedWindows }: las publicaciones que el bloqueo pisó (se recuperan al deshacer). */
  addBlock: (body) => api.post('/agenda/blocks', body),
  removeBlock: (id, { undo = false, scope, date } = {}) =>
    api.delete(`/agenda/blocks/${id}`, { query: { undo: undo ? 'true' : undefined, scope, date } }),
  addWindow: (body) => api.post('/agenda/windows', body).then((r) => r.window),
  removeWindow: (id) => api.delete(`/agenda/windows/${id}`),
  adminBook: (body) => api.post('/bookings/admin', body).then((r) => r.reservation),
};
