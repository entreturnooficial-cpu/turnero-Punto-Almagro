import { api } from '../../../shared/api/client.js';

/** Facturación con ARCA (Factura C mensual por profesional). */
export const invoicesApi = {
  arca: () => api.get('/invoices/arca'),
  overview: (from, to) => api.get('/invoices', { query: { from, to } }),
  run: (body) => api.post('/invoices/run', body),
  creditNote: (id) => api.post(`/invoices/${id}/credit-note`),
  review: (id) => api.get(`/invoices/${id}/review`),
  resolveReview: (id, action) => api.post(`/invoices/${id}/review`, { action }),
  test: () => api.post('/invoices/test'),
};

export { downloadFile as downloadInvoicePdf } from '../../../shared/api/download.js';
