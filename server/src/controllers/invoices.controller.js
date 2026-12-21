import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { isValidCuit } from '../utils/cuit.util.js';

const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Elegí un mes válido.');

/** /api/invoices: facturación con ARCA (solo la administradora). */
export function invoicesController({ invoicesService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  /** Qué hay para facturar en un mes y cómo está cada factura. */
  router.get('/', validate({ query: z.object({ period }) }), async (req, res) => {
    res.json(await invoicesService.overview(req.valid.query.period));
  });

  const sendPdf = (res, { buffer, name }) => {
    const ascii = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '_');
    const encoded = encodeURIComponent(name).replace(
      /['()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    res.set('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`);
    res.type('application/pdf').send(buffer);
  };
  router.get('/pdf', validate({ query: z.object({ period }) }), async (req, res) => {
    sendPdf(res, await invoicesService.pdfForPeriod(req.valid.query.period));
  });
  router.get('/:id/pdf', async (req, res) => {
    sendPdf(res, await invoicesService.pdfForId(req.params.id));
  });

  /** "Facturar todo el mes". */
  router.post(
    '/run',
    validate({
      body: z
        .object({
          period,
          tenant: z
            .string()
            .refine((v) => mongoose.isValidObjectId(v), 'Identificador inválido.')
            .optional(),
        })
        .strict(),
    }),
    async (req, res) => {
      res.json(await invoicesService.runMonth(req.valid.body.period, { tenantId: req.valid.body.tenant }));
    },
  );

  /** Para la guía de Ajustes: el CUIT de Entreturno (el del certificado real) que la dueña autoriza en ARCA. */
  router.get('/arca', async (_req, res) => {
    res.json({ mode: invoicesService.mode(), representativeCuit: invoicesService.representativeCuit() });
  });

  /** "Probar la conexión con ARCA" (no emite nada). */
  router.post('/test', async (_req, res) => {
    res.json(await invoicesService.testConnection());
  });

  /** "Traer de ARCA": nombre y domicilio fiscal de una CUIT. Va en el cuerpo para que no quede en los registros. */
  router.post(
    '/padron',
    validate({
      body: z
        .object({ cuit: z.string().refine(isValidCuit, 'Revisá la CUIT: el último número no coincide.') })
        .strict(),
    }),
    async (req, res) => {
      res.json(await invoicesService.padron(req.valid.body.cuit));
    },
  );

  return router;
}
