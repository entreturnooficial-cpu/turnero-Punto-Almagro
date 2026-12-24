import { Router } from 'express';

/** /api/public: lo que se ve sin entrar (para pedir acceso). */
export function publicController({ catalogService, settingsService, sitesService }) {
  const router = Router();

  /** De qué consultorio es esta dirección: nombre, lema y su dirección vigente (por si se entró por una vieja). */
  router.get('/site', (req, res) => {
    res.json(sitesService.publicInfo(req.site));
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
