import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { coverParams } from '../validations/branding.validation.js';
import { CACHE, sendImage } from '../utils/send-image.util.js';

/** /api/public: lo que se ve sin entrar (para pedir acceso). */
export function publicController({ catalogService, settingsService, brandingService }) {
  const router = Router();

  /** Cómo se ve la página: el color, el logo y las fotos de la entrada. */
  router.get('/branding', async (_req, res) => {
    const branding = await brandingService.get();
    res.json({ ...branding, cover: branding.covers[0]?.id ?? '' });
  });
  /** cover y esta foto: para las páginas que quedaron abiertas de cuando era una sola. Se pueden sacar en unos días. */
  router.get('/cover', async (_req, res) => {
    await sendImage(res, await (await brandingService.covers()).open(), 'public, max-age=300');
  });

  router.get('/covers/:photo', validate({ params: coverParams }), async (req, res) => {
    await sendImage(res, await (await brandingService.covers()).open(req.valid.params.photo), CACHE.everyone);
  });

  /** El logo también lo muestran los mails, que se leen en otra página (Gmail, Outlook). */
  router.get('/logo', async (_req, res) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    await sendImage(res, await brandingService.openLogo(), 'public, max-age=86400');
  });

  /** Para "Pedir acceso": las categorías y el aviso de datos personales vigente. */
  router.get('/signup', async (_req, res) => {
    const categories = (await catalogService.listCategories()).map((c) => ({
      id: String(c._id),
      name: c.name,
      note: c.note,
    }));
    res.json({ categories, privacy: await settingsService.privacy() });
  });

  /** El aviso de datos personales, para leerlo sin cuenta. */
  router.get('/privacy', async (_req, res) => {
    res.json(await settingsService.privacy());
  });

  return router;
}
