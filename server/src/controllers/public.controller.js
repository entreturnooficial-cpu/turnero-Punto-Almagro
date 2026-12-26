import { Router } from 'express';

/** /api/public: lo que se ve sin entrar (para pedir acceso). */
export function publicController({ catalogService, settingsService, brandingService }) {
  const router = Router();

  /** Cómo se ve la página: el color, el logo y la foto de la entrada. */
  router.get('/branding', async (_req, res) => {
    res.json(await brandingService.get());
  });

  /** La foto de la entrada y el logo. El logo también lo muestran los mails, que se leen en otra página (Gmail, Outlook). */
  for (const kind of ['cover', 'logo']) {
    router.get(`/${kind}`, async (_req, res) => {
      const loc = await brandingService.locate(kind);
      res.set('Cross-Origin-Resource-Policy', 'cross-origin');
      if (loc.url) return res.set('Cache-Control', 'private, max-age=240').redirect(302, loc.url); // el enlace vence a los 5 minutos
      res.set('Cache-Control', 'public, max-age=86400');
      res.type(loc.mime).sendFile(loc.file);
    });
  }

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
