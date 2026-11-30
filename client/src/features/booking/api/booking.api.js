import { api } from '../../../shared/api/client.js';

export const bookingApi = {
  /** Máquinas activas y si están libres en ese horario. */
  machinesAvailability: ({ date, start, end }) =>
    api.get('/catalog/machines/availability', { query: { date, start, end } }).then((r) => r.machines),
  photoUrl: (kind, id) => api.url(`/catalog/${kind}/${id}/photo`),
  /** Reserva uno o varios días. Devuelve además el link de pago de Mercado Pago (checkout). */
  book: (body) => api.post('/bookings', body),
};
