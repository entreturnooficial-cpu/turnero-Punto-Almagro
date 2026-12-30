import { randomUUID } from 'node:crypto';
import { detectFileType } from '../adapters/storage.adapter.js';
import { badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';
import { photoId } from '../utils/photo.util.js';

export const MAX_PHOTOS = 8;
const TYPES = ['jpg', 'png', 'webp'];

/**
 * Las fotos de un box, de una máquina o de la entrada. La primera es la principal.
 *  - folder: con qué empieza el nombre de sus archivos.
 *  - photos: las que tiene ahora.
 *  - save(photos): las guarda y devuelve lo que se le contesta a la página.
 */
export function photoAlbum({ storage, folder, photos, save }) {
  function find(id) {
    const photo = photos.find((p) => photoId(p) === id);
    if (!photo) throw notFound('Esa foto ya no está.');
    return photo;
  }
  const others = (id) => photos.filter((p) => photoId(p) !== id);

  async function add(file) {
    if (!file) throw badRequest('Elegí una foto.');
    const type = detectFileType(file.buffer);
    if (!TYPES.includes(type?.ext)) throw badRequest('La foto tiene que ser JPG, PNG o WEBP.');
    if (photos.length >= MAX_PHOTOS)
      throw conflict(`Entran hasta ${MAX_PHOTOS} fotos. Quitá alguna para sumar otra.`);
    const key = `fotos/${folder}${randomUUID().slice(0, 8)}.${type.ext}`;
    await storage.put(key, file.buffer, type.mime);
    return save([...photos, { key, mime: type.mime }]);
  }

  /** Pasa a ser la principal. */
  const makeFirst = (id) => save([find(id), ...others(id)]);

  /** Qué se ve en la foto (las de la entrada lo muestran). */
  function rename(id, title) {
    find(id);
    return save(photos.map((p) => (photoId(p) === id ? { key: p.key, mime: p.mime, title } : p)));
  }

  async function remove(id) {
    const { key } = find(id);
    const saved = await save(others(id));
    await storage.remove(key).catch(() => {}); // si falla, queda un archivo suelto que no ve nadie
    return saved;
  }

  /** Para mostrarla. Sin número, la principal. */
  async function open(id = photos[0] && photoId(photos[0])) {
    const { key, mime } = find(id);
    return { file: await storage.open(key), mime };
  }

  return { add, makeFirst, rename, remove, open };
}
