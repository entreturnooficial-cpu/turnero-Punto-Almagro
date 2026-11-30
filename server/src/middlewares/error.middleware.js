import { AppError } from '../handlers/errors/custom-error.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'NOT_FOUND', `No existe la ruta ${req.method} ${req.path}.`));
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res
      .status(err.status)
      .json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res
      .status(400)
      .json({ error: { code: 'BAD_REQUEST', message: 'El cuerpo de la petición no es JSON válido.' } });
  }
  if (err?.type === 'entity.too.large') {
    return res
      .status(413)
      .json({ error: { code: 'TOO_LARGE', message: 'La petición es demasiado grande.' } });
  }
  req.log?.error({ err }, 'Error no controlado');
  res
    .status(500)
    .json({ error: { code: 'INTERNAL', message: 'Ocurrió un error inesperado. Probá de nuevo.' } });
}
