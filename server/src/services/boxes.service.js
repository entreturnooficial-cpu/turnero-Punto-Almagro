import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { conflict, notFound } from '../handlers/errors/custom-error.js';
import { fmtDate, localNow, minToStr } from '../utils/time.util.js';

export function createBoxesService({ clock }) {
  const list = ({ includeInactive = false } = {}) => boxDao.findAll({ includeInactive });

  async function get(id) {
    const box = await boxDao.findById(id);
    if (!box) throw notFound('No encontramos ese consultorio.');
    return box;
  }

  async function create(data) {
    return boxDao.create({ order: await boxDao.nextOrder(), ...data });
  }

  /** Sin ningún box activo no habría nada para reservar. */
  async function assertNotTheLast(box) {
    if (box.active && (await boxDao.findAll()).length < 2)
      throw conflict('Es el único consultorio activo: tiene que quedar uno.');
  }

  /** Un box desactivado no está en la agenda: que no se lleve reservas que todavía no terminaron. */
  async function assertCanTurnOff(box) {
    const instant = clock();
    const now = localNow(instant);
    const ahead = await reservationDao.findAheadForBox(box._id, now, instant);
    const last = ahead.at(-1);
    if (last?.date === now.date && last.start <= now.min)
      throw conflict(
        `Ese consultorio tiene un turno en curso: vas a poder desactivarlo cuando termine, a las ${minToStr(last.end)}.`,
      );
    if (last) {
      const day = fmtDate(last.date).toLowerCase();
      throw conflict(
        ahead.length === 1
          ? `Ese consultorio tiene una reserva por delante, el ${day}: cambiala o cancelala antes de desactivarlo.`
          : `Ese consultorio tiene ${ahead.length} reservas por delante, hasta el ${day}: cambialas o cancelalas antes de desactivarlo.`,
      );
    }
    await assertNotTheLast(box);
  }

  async function update(id, patch) {
    const box = await get(id);
    if (patch.active === false && box.active) await assertCanTurnOff(box);
    return boxDao.update(id, patch);
  }

  /** Solo se borra un box sin historia; si tiene reservas o bloqueos, se desactiva. */
  async function remove(id) {
    const box = await get(id);
    const used =
      (await reservationDao.existsForBox(box._id)) || (await availabilityDao.existsBlockForBox(box._id));
    if (used) throw conflict('Este consultorio tiene reservas o bloqueos. Desactivalo en lugar de borrarlo.');
    await assertNotTheLast(box);
    await availabilityDao.deleteWindowsForBox(box._id);
    await boxDao.deleteById(box._id);
  }

  return { list, get, create, update, remove };
}
