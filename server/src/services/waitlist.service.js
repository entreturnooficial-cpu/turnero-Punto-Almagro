import { waitlistDao } from '../DAO/mongo/waitlist-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { buildDayItems } from '../utils/agenda.util.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';
import { addDays, isPast, overlap, startOfWeek } from '../utils/time.util.js';
import { seLiberoHorario } from '../utils/mail-templates.util.js';

export function createWaitlistService({ availabilityService, notifier, logger }) {
  const freeTurns = async (boxId, date) =>
    buildDayItems(await availabilityService.dayInput(boxId, date)).filter(
      (i) => i.kind === 'libre' && !i.past,
    );

  /**
   * Anotarse (on) o salir de la lista de espera de un horario. Devuelve si quedó anotado. Hace lo que dice el botón: si
   * ya estaba anotada (otra pestaña, o se perdió la respuesta), tocar «Avisame» no la saca.
   */
  async function toggle(user, { boxId, date, start, end, on }) {
    const slot = { userId: user._id, boxId, date, start, end };
    if (on !== true && (await waitlistDao.remove(slot))) return false;
    if (on === false) return false;
    if (isPast(date, start, availabilityService.now())) throw badRequest('Ese horario ya pasó.');
    await availabilityService.activeBox(boxId);
    if ((await freeTurns(boxId, date)).some((f) => overlap(f, { start, end })))
      throw conflict('Ese horario ya se liberó: cerrá esta ventana y reservalo.');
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
   * turno libre que lo pisa (notifyWaitlist de la demo). Cada aviso se manda una sola vez. No se avisa de un día que
   * todavía no se puede reservar (sigue anotada) ni a quien ya no puede reservar.
   */
  async function notifyFreed(boxId, date) {
    const waiting = await waitlistDao.findByBoxDate(boxId, date);
    if (!waiting.length) return 0;
    const { settings, now } = await availabilityService.dayInput(boxId, date);
    if (date > addDays(startOfWeek(now.date), (settings.bookingWeeksAhead ?? 8) * 7 + 6)) return 0;
    const free = await freeTurns(boxId, date);
    const box = await boxDao.findById(boxId);
    let sent = 0;
    for (const entry of waiting) {
      const slot = free.find((f) => overlap(f, entry));
      if (!slot) continue;
      // Se borra primero: si dos liberaciones corren juntas, solo una avisa.
      if (!(await waitlistDao.claim(entry._id))) continue;
      const user = await userDao.findById(entry.user);
      if (user?.status === 'aprobado') {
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
