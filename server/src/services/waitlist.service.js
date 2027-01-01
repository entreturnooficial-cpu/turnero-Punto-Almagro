import { waitlistDao } from '../DAO/mongo/waitlist-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { buildDayItems } from '../utils/agenda.util.js';
import { badRequest } from '../handlers/errors/custom-error.js';
import { isPast, overlap } from '../utils/time.util.js';
import { seLiberoHorario } from '../utils/mail-templates.util.js';

export function createWaitlistService({ availabilityService, notifier, logger }) {
  /** Anotarse o salir de la lista de espera de un horario. Devuelve si quedó anotado. */
  async function toggle(user, { boxId, date, start, end }) {
    const slot = { userId: user._id, boxId, date, start, end };
    if (await waitlistDao.remove(slot)) return false;
    if (isPast(date, start, availabilityService.now())) throw badRequest('Ese horario ya pasó.');
    await availabilityService.activeBox(boxId);
    try {
      await waitlistDao.create(slot);
    } catch (err) {
      if (err?.code !== 11000) throw err; // doble clic: ya quedó anotado
    }
    return true;
  }

  const mine = (user) => waitlistDao.findByUser(user._id);

  /**
   * Cuando se libera algo en un box y día, avisa a quienes esperaban un horario que ahora tiene un
   * turno libre que lo pisa (notifyWaitlist de la demo). Cada aviso se manda una sola vez.
   */
  async function notifyFreed(boxId, date) {
    const waiting = await waitlistDao.findByBoxDate(boxId, date);
    if (!waiting.length) return 0;
    const free = buildDayItems(await availabilityService.dayInput(boxId, date)).filter(
      (i) => i.kind === 'libre' && !i.past,
    );
    const box = await boxDao.findById(boxId);
    let sent = 0;
    for (const entry of waiting) {
      const slot = free.find((f) => overlap(f, entry));
      if (!slot) continue;
      // Se borra primero: si dos liberaciones corren juntas, solo una avisa.
      if (!(await waitlistDao.claim(entry._id))) continue;
      const user = await userDao.findById(entry.user);
      if (user) {
        await notifier.notify(user, ...seLiberoHorario(user, box, date, slot));
        sent++;
      }
    }
    return sent;
  }

  /**
   * Para el hook: nunca rompe la operación que liberó el turno. freed: el día o, al quitar un bloqueo de todas las
   * semanas, una función que dice si ese día quedó libre: se avisa en cada uno que alguien espera, de hoy en adelante.
   */
  async function onSlotFreed(boxId, freed) {
    try {
      const days =
        typeof freed === 'function'
          ? (await waitlistDao.findDates(boxId, availabilityService.now().date)).filter(freed)
          : [freed];
      for (const date of days) await notifyFreed(boxId, date);
    } catch (err) {
      logger.error({ err, boxId, freed }, 'No se pudo avisar a la lista de espera');
    }
  }

  return { toggle, mine, notifyFreed, onSlotFreed };
}
