import { Router } from 'express';

/** /api/public: lo que se ve sin entrar (para pedir acceso). */
export function publicController({ catalogService, settingsService, sitesService, coverService }) {
  const router = Router();

  /** De qué consultorio es esta dirección: nombre, lema y su dirección vigente (por si se entró por una vieja). */
  router.get('/site', (req, res) => {
    res.json(sitesService.publicInfo(req.site));
  });

  /** La foto de la entrada: se ve antes de tener cuenta. */
  router.get('/cover', async (req, res) => {
    const loc = await coverService.locate(req.site);
    if (loc.url) return res.set('Cache-Control', 'private, max-age=240').redirect(302, loc.url); // el enlace vence a los 5 minutos
    res.set('Cache-Control', 'public, max-age=86400');
    res.type(loc.mime).sendFile(loc.file);
  });

  /** Para "Pedir acceso": las categorías (si se cobra por categoría) y el aviso de datos personales vigente. */
  router.get('/signup', async (_req, res) => {
    const { priceByCategory } = await settingsService.get();
    const categories = (priceByCategory ? await catalogService.listCategories() : []).map((c) => ({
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
