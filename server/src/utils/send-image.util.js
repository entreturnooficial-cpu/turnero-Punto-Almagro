import { pipeline } from 'node:stream/promises';
import { notFound } from '../handlers/errors/custom-error.js';

/** Las fotos no cambian nunca: una nueva tiene otra dirección. Así el navegador las baja una sola vez. */
const FOREVER = 'max-age=31536000, immutable';
export const CACHE = {
  everyone: `public, ${FOREVER}`, // las que se ven sin entrar
  person: `private, ${FOREVER}`, // las que piden sesión: solo en su navegador
};

/** Manda una imagen guardada: { file (de a pedazos, o null si no está), mime }. */
export async function sendImage(res, { file, mime }, cache) {
  if (!file) throw notFound('Esa foto ya no está.');
  res.set('Cache-Control', cache).type(mime);
  await pipeline(file, res).catch(() => {}); // si se corta en el medio (cerraron la página), ya no hay a quién contestarle
}
