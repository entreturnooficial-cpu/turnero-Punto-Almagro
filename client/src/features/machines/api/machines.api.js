import { api } from '../../../shared/api/client.js';

export const machinesApi = {
  /** A qué horas de un turno se puede alquilar una máquina. */
  hours: ({ turnId, machineId }) => api.get(`/bookings/${turnId}/machines/${machineId}/hours`),
  /** La guarda esas horas y devuelve el link de pago de Mercado Pago. */
  rent: ({ turnId, machineId, start, end }) =>
    api.post(`/bookings/${turnId}/machines`, { machineId, start, end }).then((r) => r.checkout),
};
