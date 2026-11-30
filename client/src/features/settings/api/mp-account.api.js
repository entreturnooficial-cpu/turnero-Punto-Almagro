import { api } from '../../../shared/api/client.js';

/** La cuenta de Mercado Pago del consultorio (la conecta la administradora). */
export const mpAccountApi = {
  status: () => api.get('/payments/mp/account'),
  connect: () => api.post('/payments/mp/account/connect').then((r) => r.url),
  disconnect: () => api.delete('/payments/mp/account'),
};
