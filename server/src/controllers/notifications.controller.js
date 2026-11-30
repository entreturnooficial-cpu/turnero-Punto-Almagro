import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { emailsQuery } from '../validations/notifications.validation.js';

/** /api/notifications: la campanita y los mails enviados. */
export function notificationsController({ notifier }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    res.json(await notifier.inbox(req.user));
  });

  router.post('/read', async (req, res) => {
    await notifier.markAllRead(req.user);
    res.status(204).end();
  });

  /** Mails enviados (la "bandeja" de la demo): solo la administradora. */
  router.get('/emails', requireRole('admin'), validate({ query: emailsQuery }), async (req, res) => {
    res.json({ emails: await notifier.emails(req.valid.query) });
  });

  return router;
}
