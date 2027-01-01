import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { settingsPatchBody } from '../validations/settings.validation.js';

/** Lo que ve solo la administradora: cualquiera puede pedir una cuenta. El número para escribirle va en /api/public. */
const PRIVATE = ['billing', 'contactEmail', 'whatsapp', 'whatsappLink'];

/** /api/settings: todos leen; solo la administradora cambia. */
export function settingsController({ settingsService, availabilityService, paymentsService }) {
  const router = Router();
  router.use(requireAuth);

  /** canCharge: si se puede cobrar por Mercado Pago. Sin eso no se reserva, y la página lo dice antes de elegir. */
  router.get('/', async (req, res) => {
    const settings = (await settingsService.get()).toJSON();
    if (req.user.role !== 'admin') for (const key of PRIVATE) delete settings[key];
    settings.canCharge = await paymentsService.canCharge();
    res.json({ settings });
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

  router.patch('/', requireRole('admin'), validate({ body: settingsPatchBody }), async (req, res) => {
    res.json({ settings: await settingsService.update(req.valid.body) });
  });

  return router;
}
