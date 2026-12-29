import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { photoUpload } from '../middlewares/upload.middleware.js';
import { idParams, isoDate, minute } from '../validations/common.validation.js';

const money = z.number({ error: 'Ingresá el precio por hora.' }).int().min(0).max(10_000_000);
const categoryBody = z
  .object({
    name: z.string({ error: 'Poné un nombre.' }).trim().min(1, 'Poné un nombre.').max(60),
    note: z.string().trim().max(200),
    pricePerHour: money,
    order: z.number().int().min(0).max(1000),
    active: z.boolean(),
  })
  .strict();
const machineBody = z
  .object({
    name: z.string({ error: 'Poné un nombre.' }).trim().min(1, 'Poné un nombre.').max(60),
    desc: z.string().trim().max(500),
    pricePerHour: money,
    order: z.number().int().min(0).max(1000),
    active: z.boolean(),
  })
  .strict();
const kindParams = z.object({ kind: z.enum(['boxes', 'machines']), id: idParams.shape.id });
const slotQuery = z.object({
  date: isoDate,
  start: z.coerce.number().pipe(minute),
  end: z.coerce.number().pipe(minute),
});

/** /api/catalog: categorías de profesional, máquinas y fotos de boxes y máquinas. */
export function catalogController({ catalogService, machinesService }) {
  const router = Router();
  router.use(requireAuth);
  const admin = requireRole('admin');
  const isAdmin = (req) => req.user.role === 'admin';

  router.get('/categories', async (req, res) => {
    res.json({ categories: await catalogService.listCategories({ includeInactive: isAdmin(req) }) });
  });
  router.post(
    '/categories',
    admin,
    validate({ body: categoryBody.partial({ note: true, order: true, active: true }) }),
    async (req, res) => {
      res.status(201).json({ category: await catalogService.createCategory(req.valid.body) });
    },
  );
  router.patch(
    '/categories/:id',
    admin,
    validate({ params: idParams, body: categoryBody.partial() }),
    async (req, res) => {
      res.json({ category: await catalogService.updateCategory(req.valid.params.id, req.valid.body) });
    },
  );

  router.get('/machines', async (req, res) => {
    res.json({ machines: await catalogService.listMachines({ includeInactive: isAdmin(req) }) });
  });
  /** Para la reserva: las máquinas activas y si están libres durante todo ese horario. */
  router.get('/machines/availability', validate({ query: slotQuery }), async (req, res) => {
    res.json({ machines: await machinesService.availability(req.valid.query) });
  });
  router.post(
    '/machines',
    admin,
    validate({ body: machineBody.partial({ desc: true, order: true, active: true }) }),
    async (req, res) => {
      res.status(201).json({ machine: await catalogService.createMachine(req.valid.body) });
    },
  );
  router.patch(
    '/machines/:id',
    admin,
    validate({ params: idParams, body: machineBody.partial() }),
    async (req, res) => {
      res.json({ machine: await catalogService.updateMachine(req.valid.params.id, req.valid.body) });
    },
  );

  /** Fotos: cualquiera con sesión las ve; solo la administradora las cambia. */
  router.get('/:kind/:id/photo', validate({ params: kindParams }), async (req, res) => {
    const loc = await catalogService.photoLocation(req.valid.params.kind, req.valid.params.id);
    if (loc.url) return res.redirect(302, loc.url);
    res.set('Cache-Control', 'private, max-age=300');
    res.type(loc.mime).sendFile(loc.file);
  });
  router.post('/:kind/:id/photo', admin, validate({ params: kindParams }), photoUpload, async (req, res) => {
    const item = await catalogService.savePhoto(req.valid.params.kind, req.valid.params.id, req.file);
    res.json({ item });
  });
  router.delete('/:kind/:id/photo', admin, validate({ params: kindParams }), async (req, res) => {
    await catalogService.removePhoto(req.valid.params.kind, req.valid.params.id);
    res.status(204).end();
  });

  return router;
}
