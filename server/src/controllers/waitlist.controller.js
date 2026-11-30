import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole, requireApproved } from '../middlewares/auth.middleware.js';
import { waitlistToggleBody } from '../validations/waitlist.validation.js';

/** /api/waitlist: "Avisame si se libera" (inquilinos aprobados). */
export function waitlistController({ waitlistService }) {
  const router = Router();
  router.use(requireAuth, requireRole('tenant'), requireApproved);

  router.post('/toggle', validate({ body: waitlistToggleBody }), async (req, res) => {
    res.json({ waiting: await waitlistService.toggle(req.user, req.valid.body) });
  });

  router.get('/mine', async (req, res) => {
    res.json({ entries: await waitlistService.mine(req.user) });
  });

  return router;
}
