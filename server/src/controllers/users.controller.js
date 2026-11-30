import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';
import { listUsersQuery, userStatusBody, userProfileBody } from '../validations/users.validation.js';

/** /api/users: gestión de inquilinos, solo la administradora. */
export function usersController({ usersService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.get('/', validate({ query: listUsersQuery }), async (req, res) => {
    res.json({ users: await usersService.list(req.valid.query) });
  });

  router.get('/:id', validate({ params: idParams }), async (req, res) => {
    res.json({ user: await usersService.get(req.valid.params.id) });
  });

  router.get('/:id/summary', validate({ params: idParams }), async (req, res) => {
    res.json(await usersService.summary(req.valid.params.id));
  });

  router.patch('/:id/profile', validate({ params: idParams, body: userProfileBody }), async (req, res) => {
    res.json({ user: await usersService.updateProfile(req.valid.params.id, req.valid.body) });
  });

  router.patch('/:id/status', validate({ params: idParams, body: userStatusBody }), async (req, res) => {
    res.json({ user: await usersService.setStatus(req.valid.params.id, req.valid.body.status) });
  });

  return router;
}
