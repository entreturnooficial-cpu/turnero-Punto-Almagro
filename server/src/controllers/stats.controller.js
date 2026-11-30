import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';

/** /api/stats: resumen de la administradora. */
export function statsController({ statsService, jobsService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  /** Ingresos del mes, ocupación, pendientes, saldos, devoluciones y próximos 7 días. */
  router.get('/', async (_req, res) => {
    res.json(await statsService.summary());
  });

  /** Botón "Enviar recordatorios de mañana" (no repite los que ya salieron). */
  router.post('/reminders', async (_req, res) => {
    res.json({ sent: await jobsService.sendReminders() });
  });

  return router;
}
