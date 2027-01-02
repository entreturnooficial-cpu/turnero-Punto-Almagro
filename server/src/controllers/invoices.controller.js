import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { isValidCuit } from '../utils/cuit.util.js';

const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Elegí fechas válidas.');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elegí fechas válidas.');
const fields = { period: period.optional(), from: date.optional(), to: date.optional() };
const validRange = (v) => Boolean((v.period && !v.from && !v.to) || (!v.period && v.from && v.to));
const rangeSchema = z.object(fields).refine(validRange, 'Elegí fechas válidas.');
const args = (v) => (v.period ? [v.period] : [v.from, v.to]);
const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), 'Identificador inválido.');
// Lo que mostró el cartel de «Facturar» (monto y turnos): si cambió, no se factura nada.
const expected = z
  .object({ amount: z.number().nonnegative(), reservations: z.array(objectId).max(5000) })
  .strict();

/** /api/invoices: facturación con ARCA (la administradora) y, en /mine, las facturas que recibió cada profesional. */
export function invoicesController({ invoicesService }) {
  const router = Router();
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

  /* ---------- Las de la profesional (también con la cuenta suspendida): solo las suyas ---------- */

  const onlyTenant = [requireAuth, requireRole('tenant')];
  router.get('/mine', onlyTenant, async (req, res) => {
    res.json(await invoicesService.mine(req.user));
  });
  router.get('/mine/:id/pdf', onlyTenant, async (req, res) => {
    sendPdf(res, await invoicesService.myPdf(req.user, req.params.id));
  });
  router.get('/mine/:id/credit-note/pdf', onlyTenant, async (req, res) => {
    sendPdf(res, await invoicesService.myCreditNotePdf(req.user, req.params.id));
  });

  /* ---------- Todo lo que sigue, solo la administradora ---------- */

  router.use(requireAuth, requireRole('admin'));

  /** Qué hay para facturar en un mes y cómo está cada factura. */
  router.get('/', validate({ query: rangeSchema }), async (req, res) => {
    res.json(await invoicesService.overview(...args(req.valid.query)));
  });
  router.get('/pdf', validate({ query: rangeSchema }), async (req, res) => {
    sendPdf(res, await invoicesService.pdfForPeriod(...args(req.valid.query)));
  });
  router.get('/:id/pdf', async (req, res) => {
    sendPdf(res, await invoicesService.pdfForId(req.params.id));
  });

  router.get('/:id/credit-note/pdf', async (req, res) => {
    sendPdf(res, await invoicesService.pdfForCreditNote(req.params.id));
  });

  /** Nota de crédito: anula una factura emitida (por turnos cancelados o porque salió mal). */
  router.post('/:id/credit-note', async (req, res) => {
    res.json(await invoicesService.creditNote(req.params.id, req.user._id));
  });

  /** Una factura para revisar: qué tiene ARCA con ese número y qué corresponde hacer. */
  router.get('/:id/review', async (req, res) => {
    res.json(await invoicesService.review(req.params.id));
  });
  router.post(
    '/:id/review',
    validate({ body: z.object({ action: z.enum(['vincular', 'liberar']) }).strict() }),
    async (req, res) => {
      res.json(await invoicesService.resolveReview(req.params.id, req.valid.body.action, req.user._id));
    },
  );

  /** "Facturar todo el mes". */
  router.post(
    '/run',
    validate({
      body: z
        .object({
          ...fields,
          tenant: objectId.optional(),
          expected: expected.optional(),
        })
        .strict()
        .refine(validRange, 'Elegí fechas válidas.')
        .refine((v) => !v.expected || v.tenant, 'Falta a quién se le factura.'),
    }),
    async (req, res) => {
      const { period, from, to, tenant, expected: shown } = req.valid.body;
      const options = { tenantId: tenant, expected: shown };
      res.json(
        await (period
          ? invoicesService.runMonth(period, options)
          : invoicesService.runRange(from, to, options)),
      );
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
