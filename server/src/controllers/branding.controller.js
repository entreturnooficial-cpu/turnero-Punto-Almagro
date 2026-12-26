import { Router } from 'express';
import QRCode from 'qrcode';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { photoUpload } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { brandingBody } from '../validations/branding.validation.js';

/** /api/branding: cómo se ve la página y el código QR de su link. Solo la administradora (lo que ven todos: /api/public). */
export function brandingController({ env, brandingService }) {
  const router = Router();
  router.use(requireAuth, requireRole('admin'));

  router.patch('/', validate({ body: brandingBody }), async (req, res) => {
    res.json(await brandingService.setColor(req.valid.body.color));
  });

  for (const kind of ['cover', 'logo']) {
    router.post(`/${kind}`, photoUpload, async (req, res) => {
      res.json(await brandingService.saveImage(kind, req.file?.buffer));
    });
    router.delete(`/${kind}`, async (_req, res) => {
      res.json(await brandingService.removeImage(kind));
    });
  }

  /** El código QR de la página, para mostrarlo, bajarlo o imprimirlo. Grande y con borde. */
  router.get('/qr.png', async (_req, res) => {
    const options = { type: 'png', width: 1200, margin: 4, errorCorrectionLevel: 'M' };
    res.type('png').send(await QRCode.toBuffer(env.CLIENT_URL, options));
  });

  return router;
}
