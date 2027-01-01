import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole, requireApproved } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';
import {
  agendaRangeQuery,
  blockBody,
  blockDayBody,
  windowBody,
  undoQuery,
} from '../validations/agenda.validation.js';

/** /api/agenda: agenda, bloqueos y ratos libres. */
export function agendaController({ availabilityService }) {
  const router = Router();
  router.use(requireAuth);

  /** Agenda de un rango de días. El inquilino ve "ocupado" sin datos ajenos; la admin ve todo. */
  router.get('/', requireApproved, validate({ query: agendaRangeQuery }), async (req, res) => {
    const { from, to } = req.valid.query;
    res.json(await availabilityService.getAgenda(req.user, from, to));
  });

  router.post('/blocks', requireRole('admin'), validate({ body: blockBody }), async (req, res) => {
    const { block, blocks, removed } = await availabilityService.addBlock(req.valid.body);
    res.status(201).json({ block, blocks, removedWindows: removed });
  });

  router.delete(
    '/blocks/:id',
    requireRole('admin'),
    validate({ params: idParams, query: undoQuery }),
    async (req, res) => {
      const { block, restored, free } = await availabilityService.removeBlock(req.valid.params.id, {
        undo: req.valid.query.undo === 'true',
        scope: req.valid.query.scope,
        date: req.valid.query.date,
      });
      res.json({ block, restoredWindows: restored, free });
    },
  );

  /** Deshacer "Liberar solo este día": el bloqueo semanal vuelve a ocupar ese día. */
  router.post(
    '/blocks/:id/days',
    requireRole('admin'),
    validate({ params: idParams, body: blockDayBody }),
    async (req, res) => {
      res.json({ block: await availabilityService.blockDayAgain(req.valid.params.id, req.valid.body.date) });
    },
  );

  router.post('/windows', requireRole('admin'), validate({ body: windowBody }), async (req, res) => {
    res.status(201).json({ window: await availabilityService.addWindow(req.valid.body) });
  });

  router.delete('/windows/:id', requireRole('admin'), validate({ params: idParams }), async (req, res) => {
    await availabilityService.removeWindow(req.valid.params.id);
    res.status(204).end();
  });

  return router;
}
