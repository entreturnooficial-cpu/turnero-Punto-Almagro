import { api } from '../../../shared/api/client.js';

/** Bloqueos ("lo uso yo"), horarios publicados y reservas cargadas por la administradora. */
export const adminAgendaApi = {
  /** Devuelve { block, removedWindows }: las publicaciones que el bloqueo pisó (se recuperan al deshacer). */
  addBlock: (body) => api.post('/agenda/blocks', body),
  /**
   * Devuelve { block, free }: cómo estaba, para volver a ponerlo, y si lo que se liberó se puede reservar. De uno de todas
   * las semanas, scope 'day' libera solo el día date.
   */
  removeBlock: (id, { undo = false, scope, date } = {}) =>
    api.delete(`/agenda/blocks/${id}`, { query: { undo: undo ? 'true' : undefined, scope, date } }),
  /** Deshacer que se liberó un solo día de un bloqueo de todas las semanas. */
  blockDayAgain: (id, date) => api.post(`/agenda/blocks/${id}/days`, { date }).then((r) => r.block),
  addWindow: (body) => api.post('/agenda/windows', body).then((r) => r.window),
  removeWindow: (id) => api.delete(`/agenda/windows/${id}`),
  /**
   * Devuelve { reservation, mailed, invoiced }. late: para cargar un turno que ya empezó o ya pasó; total y deposit: lo que
   * se le mostró que sale (si ya no es eso, no se guarda); mailed: si salió el mail; invoiced: si esa fecha ya se le había
   * facturado.
   */
  adminBook: (body) => api.post('/bookings/admin', body),
};
