import { api } from '../../../shared/api/client.js';

export const reservationsApi = {
  mine: () => api.get('/bookings/mine').then((r) => r.reservations),
  refundPreview: (id) => api.get(`/bookings/${id}/refund-preview`),
  cancel: (id) => api.post(`/bookings/${id}/cancel`),
  /** Acepta el box al que la pasaron. `at`: el cambio que vio, por si se lo volvieron a mover. */
  confirmBoxChange: ({ id, at }) =>
    api.post(`/bookings/${id}/box-change/confirm`, { at }).then((r) => r.reservation),

  /* Máquinas alquiladas por horas dentro de un turno. */
  /** Qué horas de ese turno se puede alquilar la máquina. */
  machineHours: ({ id, machineId }) => api.get(`/bookings/${id}/machines/${machineId}/hours`),
  /** La alquila esas horas: devuelve el link de pago de Mercado Pago. */
  rentMachine: ({ id, machineId, start, end }) =>
    api.post(`/bookings/${id}/machines`, { machineId, start, end }).then((r) => r.checkout),
  /** Cuánto se devuelve si se quita (y si todavía se puede). */
  machineRefund: ({ id, machineId, start }) =>
    api.get(`/bookings/${id}/machines/${machineId}/refund-preview`, { query: { start } }),
  removeMachine: ({ id, machineId, start }) =>
    api.post(`/bookings/${id}/machines/${machineId}/remove`, { start }),
};

/** Lo que hace la administradora con una reserva. */
export const adminReservationsApi = {
  get: (id) => api.get(`/bookings/${id}`).then((r) => r.reservation),
  list: (filters) => api.get('/bookings', { query: filters }).then((r) => r.reservations),
  registerBalance: (id, method) => api.post(`/bookings/${id}/balance`, { method }),
  markRefunded: (id) => api.post(`/bookings/${id}/refunded`),
  boxPrices: (id) => api.get(`/bookings/${id}/box-prices`).then((r) => r.prices),
  reschedule: (id, to) => api.post(`/bookings/${id}/reschedule`, to).then((r) => r.reservation),
  termsText: (version) => api.get(`/settings/terms/${version}`),
  refunds: () => api.get('/refunds').then((r) => r.refunds),
  retryRefund: (id) => api.post(`/refunds/${id}/retry`),
  refundDone: (id) => api.post(`/refunds/${id}/done`),
};
