import { api } from '../../../shared/api/client.js';

export const paymentsApi = {
  /** Estado de un pago para la pantalla de vuelta. sync: le pregunta a Mercado Pago si el aviso no llegó. */
  status: (id, { sync = false } = {}) =>
    api.get(`/payments/checkouts/${id}`, { query: { sync: sync ? '1' : undefined } }),
  simulate: (id, approve) => api.post(`/payments/simulated/${id}`, { approve }),
  /** Link de pago nuevo para una reserva que espera el pago por Mercado Pago. */
  checkoutForBooking: (reservationId) =>
    api.post(`/bookings/${reservationId}/checkout`).then((r) => r.checkout),
  /** Link de pago del saldo de una reserva confirmada. */
  balance: (reservationId) => api.post(`/bookings/${reservationId}/balance`, {}).then((r) => r.checkout),
  /**
   * Saldos que una profesional le pagó juntos a la administradora: [{ id, amount }], con lo que se le mostró de cada uno. Si
   * alguno cambió, no se registra ninguno. Devuelve también si salió el mail (mailed).
   */
  registerBalances: (items) => api.post('/bookings/balances', { items }),
  /** Lo que entró y lo que se devolvió en un mes («2027-01»). */
  history: (month) => api.get('/payments/history', { query: { month } }),
};
