import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { notFound } from '../handlers/errors/custom-error.js';
import { photoList } from '../utils/photo.util.js';
import { localNow } from '../utils/time.util.js';
import { photoAlbum } from './photos.service.js';

/** Máquinas, y fotos de boxes y máquinas. */
export function createCatalogService({ storage, clock = () => new Date() }) {
  /** Las desactivadas dicen cuántas reservas por delante las tienen (booked): desactivarla no las cambia. */
  async function listMachines(opts) {
    const machines = await catalogDao.listMachines(opts);
    if (machines.every((m) => m.active)) return machines;
    const instant = clock();
    const counts = await reservationDao.countAheadByMachine(localNow(instant), instant);
    const booked = new Map(counts.map((c) => [String(c._id), c.count]));
    return machines.map((m) => (m.active ? m : { ...m.toJSON(), booked: booked.get(m.id) ?? 0 }));
  }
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
