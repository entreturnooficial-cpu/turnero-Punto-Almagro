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
};
