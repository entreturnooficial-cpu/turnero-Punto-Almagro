/** Error con código HTTP y un mensaje apto para mostrar al usuario. */
export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details) => new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Tenés que ingresar para continuar.') =>
  new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'No tenés permiso para hacer esto.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (message = 'No encontramos lo que buscabas.') =>
  new AppError(404, 'NOT_FOUND', message);
export const conflict = (message) => new AppError(409, 'CONFLICT', message);
