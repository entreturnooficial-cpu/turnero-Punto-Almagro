import { api } from '../../../shared/api/client.js';

export const reservationsApi = {
  mine: () => api.get('/bookings/mine').then((r) => r.reservations),
  refundPreview: (id) => api.get(`/bookings/${id}/refund-preview`),
  /** refund: cuánto se mostró que se devuelve. Si ya no es eso, la API no cancela y lo dice. */
  cancel: ({ id, refund }) => api.post(`/bookings/${id}/cancel`, { refund }),
  /** Cuánto vuelve si se quita una máquina alquilada por horas (start: a qué hora empezaba). */
  machineRefund: ({ id, machineId, start }) =>
    api.get(`/bookings/${id}/machines/${machineId}/refund-preview`, { query: { start } }),
  /** La quita del turno: el turno sigue en pie. */
  removeMachine: ({ id, machineId, start }) =>
    api.post(`/bookings/${id}/machines/${machineId}/remove`, { start }),
  /** Acepta el box al que la pasaron. `at`: el cambio que vio, por si se lo volvieron a mover. */
  confirmBoxChange: ({ id, at }) =>
    api.post(`/bookings/${id}/box-change/confirm`, { at }).then((r) => r.reservation),
};

/** Lo que hace la administradora con una reserva. */
export const adminReservationsApi = {
  get: (id) => api.get(`/bookings/${id}`).then((r) => r.reservation),
  registerBalance: (id, method) => api.post(`/bookings/${id}/balance`, { method }),
  markRefunded: (id) => api.post(`/bookings/${id}/refunded`),
  /** Saca un turno que cargó ella por error y que ya empezó. Devuelve también si salió el mail (mailed). */
  removeLate: (id) => api.post(`/bookings/${id}/remove-late`),
  boxPrices: (id) => api.get(`/bookings/${id}/box-prices`).then((r) => r.prices),
  reschedule: (id, to) => api.post(`/bookings/${id}/reschedule`, to).then((r) => r.reservation),
  termsText: (version) => api.get(`/settings/terms/${version}`),
  refunds: () => api.get('/refunds').then((r) => r.refunds),
  retryRefund: (id) => api.post(`/refunds/${id}/retry`),
  refundDone: (id) => api.post(`/refunds/${id}/done`),
};
