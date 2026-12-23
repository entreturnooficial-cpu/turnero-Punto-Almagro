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

/** Baja un PDF de la API (con la sesión) y lo guarda con ese nombre en la compu o el celular. */
export async function downloadInvoicePdf(path, filename, query) {
  const blob = await api.blob(path, { query });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Se libera después: si se libera enseguida, algunos navegadores cortan la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
