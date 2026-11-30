import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';

const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Elegí un mes válido.');

/** /api/invoices: facturación con ARCA (solo la administradora). */
export function invoicesController({ invoicesService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  /** Qué hay para facturar en un mes y cómo está cada factura. */
  router.get('/', validate({ query: z.object({ period }) }), async (req, res) => {
    res.json(await invoicesService.overview(req.valid.query.period));
  });

  /** "Facturar todo el mes". */
  router.post('/run', validate({ body: z.object({ period }).strict() }), async (req, res) => {
    res.json(await invoicesService.runMonth(req.valid.body.period));
  });

  /** "Probar la conexión con ARCA" (no emite nada). */
  router.post('/test', async (_req, res) => {
    res.json(await invoicesService.testConnection());
  });

  return router;
}
