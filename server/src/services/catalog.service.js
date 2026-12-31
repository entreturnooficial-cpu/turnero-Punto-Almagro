import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { notFound } from '../handlers/errors/custom-error.js';
import { photoList } from '../utils/photo.util.js';
import { photoAlbum } from './photos.service.js';

/** Máquinas, y fotos de boxes y máquinas. */
export function createCatalogService({ storage }) {
  const listMachines = (opts) => catalogDao.listMachines(opts);
  const createMachine = (data) => catalogDao.createMachine(data);

  async function updateMachine(id, patch) {
    const m = await catalogDao.updateMachine(id, patch);
    if (!m) throw notFound('Ese equipo ya no existe.');
    return m;
  }

  /** Las fotos de un box o de una máquina: photosOf('boxes', id).add(archivo). */
  async function photosOf(kind, id) {
    const isBox = kind === 'boxes';
    const item = isBox ? await boxDao.findById(id) : await catalogDao.findMachine(id);
    if (!item) throw notFound(isBox ? 'Ese consultorio ya no existe.' : 'Ese equipo ya no existe.');
    return photoAlbum({
      storage,
      folder: `${kind}/${id}-`,
      photos: photoList(item.photos, item.photo),
      save(photos) {
        const patch = { photos, photo: null };
        return isBox ? boxDao.update(id, patch) : catalogDao.updateMachine(id, patch);
      },
    });
  }

  return {
    listMachines,
    createMachine,
    updateMachine,
    photosOf,
  };
}
