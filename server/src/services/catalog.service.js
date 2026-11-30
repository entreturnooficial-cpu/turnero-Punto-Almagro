import { randomUUID } from 'node:crypto';
import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { detectFileType } from '../adapters/storage.adapter.js';
import { badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Categorías de profesional, máquinas y fotos de boxes y máquinas. */
export function createCatalogService({ storage }) {
  const listCategories = (opts) => catalogDao.listCategories(opts);

  async function createCategory(data) {
    return catalogDao.createCategory(data);
  }

  /** "Quitar" una categoría la desactiva; no se puede si la usan profesionales o si es la última. */
  async function updateCategory(id, patch) {
    const current = await catalogDao.findCategory(id);
    if (!current) throw notFound('Esa categoría ya no existe.');
    if (patch.active === false && current.active) {
      if ((await userDao.countByCategory(id)) > 0) {
        throw conflict('Hay profesionales con esa categoría. Pasalas antes a otra.');
      }
      if ((await catalogDao.countCategories()) <= 1)
        throw conflict('Tiene que quedar al menos una categoría.');
    }
    return catalogDao.updateCategory(id, patch);
  }

  const listMachines = (opts) => catalogDao.listMachines(opts);
  const createMachine = (data) => catalogDao.createMachine(data);

  async function updateMachine(id, patch) {
    const m = await catalogDao.updateMachine(id, patch);
    if (!m) throw notFound('Esa máquina ya no existe.');
    return m;
  }

  /** Foto de un box o una máquina: solo imágenes (reconocidas por su contenido), hasta 5 MB. */
  async function savePhoto(kind, id, file) {
    if (!file) throw badRequest('Elegí una foto.');
    const type = detectFileType(file.buffer);
    if (!type || !IMAGE_TYPES.includes(type.mime)) throw badRequest('La foto tiene que ser JPG, PNG o WEBP.');
    const key = `fotos/${kind}/${id}-${randomUUID().slice(0, 8)}.${type.ext}`;
    const target = kind === 'boxes' ? await boxDao.findById(id) : await catalogDao.findMachine(id);
    if (!target) throw notFound(kind === 'boxes' ? 'Ese box ya no existe.' : 'Esa máquina ya no existe.');
    await storage.put(key, file.buffer, type.mime);
    const old = target.photo?.key;
    const photo = { key, mime: type.mime };
    const updated =
      kind === 'boxes' ? await boxDao.update(id, { photo }) : await catalogDao.updateMachine(id, { photo });
    if (old) await storage.remove?.(old).catch(() => {});
    return updated;
  }

  async function removePhoto(kind, id) {
    const target = kind === 'boxes' ? await boxDao.findById(id) : await catalogDao.findMachine(id);
    if (!target) throw notFound();
    if (target.photo?.key) await storage.remove?.(target.photo.key).catch(() => {});
    return kind === 'boxes'
      ? boxDao.update(id, { photo: null })
      : catalogDao.updateMachine(id, { photo: null });
  }

  async function photoLocation(kind, id) {
    const target = kind === 'boxes' ? await boxDao.findById(id) : await catalogDao.findMachine(id);
    if (!target?.photo?.key) throw notFound('No tiene foto.');
    return { ...(await storage.locate(target.photo.key)), mime: target.photo.mime };
  }

  return {
    listCategories,
    createCategory,
    updateCategory,
    listMachines,
    createMachine,
    updateMachine,
    savePhoto,
    removePhoto,
    photoLocation,
  };
}
