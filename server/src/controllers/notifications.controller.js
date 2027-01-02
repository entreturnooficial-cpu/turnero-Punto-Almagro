import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { emailsQuery, readBody } from '../validations/notifications.validation.js';

/** /api/notifications: la campanita y los mails enviados. */
export function notificationsController({ notifier }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    res.json(await notifier.inbox(req.user));
  });

  router.post('/read', validate({ body: readBody }), async (req, res) => {
    await notifier.markRead(req.user, req.valid.body.until);
    res.status(204).end();
  });

  /** Mails enviados (la "bandeja" de la demo): solo la administradora. */
  router.get('/emails', requireRole('admin'), validate({ query: emailsQuery }), async (req, res) => {
    res.json({ emails: await notifier.emails(req.valid.query) });
  });

  return router;
}
