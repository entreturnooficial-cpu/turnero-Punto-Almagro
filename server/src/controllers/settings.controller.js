import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { settingsPatchBody } from '../validations/settings.validation.js';
import { exportSiteData } from '../services/backup.service.js';
import { localNow } from '../utils/time.util.js';

/** /api/settings: todos leen; solo la administradora cambia. */
export function settingsController({ settingsService, availabilityService, clock = () => new Date() }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (_req, res) => {
    res.json({ settings: await settingsService.get() });
  });

  /** Feriados del próximo año y cuántas reservas hay por día, para elegir cuáles se atienden. */
  router.get('/holidays', requireRole('admin'), async (_req, res) => {
    res.json(await availabilityService.holidays());
  });

  /** El texto de una versión del reglamento (para ver qué aceptó una reserva). */
  router.get('/terms/:version', async (req, res) => {
    const version = Number(req.params.version);
    const text = Number.isInteger(version) && version > 0 ? await settingsService.termsText(version) : null;
    if (!text)
      return res
        .status(404)
        .json({ error: { code: 'NOT_FOUND', message: 'No encontramos esa versión del reglamento.' } });
    res.json({ version, text });
  });

  /** Todos los datos del consultorio en un archivo, para tener una copia propia (solo la administración). */
  router.get('/export', requireRole('admin'), async (req, res) => {
    const data = await exportSiteData(req.site, clock());
    res.attachment(`datos-${req.site.slug}-${localNow(clock()).date}.json`);
    res.type('application/json').send(JSON.stringify(data, null, 2));
  });

  router.patch('/', requireRole('admin'), validate({ body: settingsPatchBody }), async (req, res) => {
    res.json({ settings: await settingsService.update(req.valid.body) });
  });

  return router;
}
