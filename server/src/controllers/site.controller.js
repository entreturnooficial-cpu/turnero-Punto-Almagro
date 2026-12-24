import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { photoUpload } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { PRICES } from '../utils/constants/plan.constants.js';
import { planState } from '../utils/plan.util.js';
import { localNow } from '../utils/time.util.js';
import { sitePatchBody } from '../validations/site.validation.js';

/** /api/site: cómo se presenta el consultorio y su plan. Solo la administración. */
export function siteController({ sitesService, coverService, clock }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.get('/plan', async (req, res) => {
    const site = await sitesService.findById(req.site._id); // el de ahora, no el que se recuerda medio minuto
    res.json({ ...planState(site.plan, localNow(clock()).date), prices: PRICES });
  });

  router.patch('/', validate({ body: sitePatchBody }), async (req, res) => {
    res.json(sitesService.publicInfo(await sitesService.update(req.site, req.valid.body)));
  });

  /** La foto de la entrada. */
  router.post('/cover', photoUpload, async (req, res) => {
    res.json(sitesService.publicInfo(await coverService.save(req.site, req.file?.buffer)));
  });
  router.delete('/cover', async (req, res) => {
    res.json(sitesService.publicInfo(await coverService.remove(req.site)));
  });

  return router;
}
