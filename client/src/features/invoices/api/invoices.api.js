import { api } from '../../../shared/api/client.js';

/** Facturación con ARCA (Factura C mensual por profesional). */
export const invoicesApi = {
  overview: (period) => api.get('/invoices', { query: { period } }),
  run: (period) => api.post('/invoices/run', { period }),
  test: () => api.post('/invoices/test'),
};
