import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';

/** /api/refunds: devoluciones pendientes (automáticas por Mercado Pago o a mano). Solo la administradora. */
export function refundsController({ refundsService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.get('/', async (_req, res) => {
    res.json({ refunds: await refundsService.listOpen() });
  });

  /** "Intentar ahora": una devolución de Mercado Pago que no salió. */
  router.post('/:id/retry', validate({ params: idParams }), async (req, res) => {
    res.json({ refund: await refundsService.retryNow(req.valid.params.id) });
  });

  /** "Ya la devolví": la hizo la administradora (en efectivo o desde su Mercado Pago). */
  router.post('/:id/done', validate({ params: idParams }), async (req, res) => {
    res.json({ refund: await refundsService.markDone(req.valid.params.id) });
  });

  return router;
}
