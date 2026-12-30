import { Router } from 'express';
import QRCode from 'qrcode';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { photoUpload } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { brandingBody, coverBody, coverParams } from '../validations/branding.validation.js';

/** /api/branding: cómo se ve la página y el código QR de su link. Solo la administradora (lo que ven todos: /api/public). */
export function brandingController({ env, brandingService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.patch('/', validate({ body: brandingBody }), async (req, res) => {
    res.json(await brandingService.setColor(req.valid.body.color));
  });

  router.post('/logo', photoUpload, async (req, res) => {
    res.json(await brandingService.saveLogo(req.file));
  });
  router.delete('/logo', async (_req, res) => {
    res.json(await brandingService.removeLogo());
  });

  /** Las fotos de la entrada: se suman, se les pone qué se ve, se elige cuál va primera y se quitan. */
  const cover = validate({ params: coverParams });
  router.post('/covers', photoUpload, async (req, res) => {
    res.json(await (await brandingService.covers()).add(req.file));
  });
  router.patch('/covers/:photo', cover, validate({ body: coverBody }), async (req, res) => {
    const { params, body } = req.valid;
    res.json(await (await brandingService.covers()).rename(params.photo, body.title));
  });
  router.post('/covers/:photo/first', cover, async (req, res) => {
    res.json(await (await brandingService.covers()).makeFirst(req.valid.params.photo));
  });
  router.delete('/covers/:photo', cover, async (req, res) => {
    res.json(await (await brandingService.covers()).remove(req.valid.params.photo));
  });

  /** El código QR de la página, para mostrarlo, bajarlo o imprimirlo. Grande y con borde. */
  router.get('/qr.png', async (_req, res) => {
    const options = { type: 'png', width: 1200, margin: 4, errorCorrectionLevel: 'M' };
    res.type('png').send(await QRCode.toBuffer(env.CLIENT_URL, options));
  });

  return router;
}
