import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';
import { createBoxBody, updateBoxBody } from '../validations/boxes.validation.js';

/** /api/boxes: el inquilino ve los activos; la administradora los gestiona. */
export function boxesController({ boxesService }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    res.json({ boxes: await boxesService.list({ includeInactive: req.user.role === 'admin' }) });
  });

  router.post('/', requireRole('admin'), validate({ body: createBoxBody }), async (req, res) => {
    res.status(201).json({ box: await boxesService.create(req.valid.body) });
  });

  router.patch(
    '/:id',
    requireRole('admin'),
    validate({ params: idParams, body: updateBoxBody }),
    async (req, res) => {
      res.json({ box: await boxesService.update(req.valid.params.id, req.valid.body) });
    },
  );

  router.delete('/:id', requireRole('admin'), validate({ params: idParams }), async (req, res) => {
    await boxesService.remove(req.valid.params.id);
    res.status(204).end();
  });

  return router;
}
