import multer from 'multer';
import { AppError, badRequest } from '../handlers/errors/custom-error.js';
import { MAX_UPLOAD_MB } from '../utils/constants/payment.constants.js';
import { backInSite } from './site.middleware.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
});

/**
 * Una foto en el campo "file" (boxes y máquinas), con errores en castellano. multer lee el archivo de a
 * partes y en el camino se puede perder el consultorio en curso: backInSite vuelve a entrar antes de seguir.
 */
export function photoUpload(req, res, next) {
  const done = backInSite(req, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(413, 'TOO_LARGE', `El archivo supera los ${MAX_UPLOAD_MB} MB.`));
    }
    if (err instanceof multer.MulterError)
      return next(badRequest('No pudimos leer el archivo. Probá de nuevo.'));
    next(err);
  });
  upload.single('file')(req, res, done);
}
