import { waitlistDao } from '../DAO/mongo/waitlist-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { buildDayItems } from '../utils/agenda.util.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';
import { addDays, isPast, overlap, startOfWeek } from '../utils/time.util.js';
import { seLiberaronHorarios, seLiberoHorario } from '../utils/mail-templates.util.js';

/** Los turnos que se pueden reservar ese día (day: lo que da availabilityService.dayInput). */
const freeTurns = (day) => buildDayItems(day).filter((i) => i.kind === 'libre' && !i.past);

/** De qué día a qué día va lo que se pide. La semana, de lunes a domingo. */
function spanOf(scope, date) {
  if (scope !== 'semana') return { from: date, to: date };
  const from = startOfWeek(date);
  return { from, to: addDays(from, 6) };
}

export function createWaitlistService({ availabilityService, notifier, logger }) {
  /** Los horarios que ella ve ocupados en un box entre esos días, de ahora en adelante: [{ date, start, end }]. */
  async function busyFor(user, boxId, { from, to }) {
    const { days } = await availabilityService.getAgenda(user, from, to);
    const now = availabilityService.now();
    return days.flatMap(({ date, boxes }) =>
      (boxes[boxId] ?? [])
        .filter((i) => i.kind === 'ocupado' && !isPast(date, i.start, now))
        .map(({ start, end }) => ({ date, start, end })),
    );
  }

  /**
   * Anotarse (on) o salir de la lista de espera de un horario o, según scope, de todos los de ese día o esa semana en
   * ese box. Devuelve si quedó en la lista (waiting) y cuántos horarios fueron (count). Hace lo que dice el botón: si ya
   * estaba anotada (otra pestaña, o se perdió la respuesta), tocar «Avisame» no la saca.
   */
  async function toggle(user, { boxId, date, start, end, on, scope = 'turno' }) {
    const who = { userId: user._id, boxId };
    const slot = { date, start, end };
    const span = scope !== 'turno' && spanOf(scope, date);
    if (on !== true) {
      const count = await (span ? waitlistDao.removeBetween(who, span) : waitlistDao.remove(who, slot));
      if (count || on === false) return { waiting: false, count };
    }
    if (isPast(date, start, availabilityService.now())) throw badRequest('Ese horario ya pasó.');
    await availabilityService.activeBox(boxId);
    // Si el que tocó ya está libre se lo decimos, también si le servía cualquiera: le conviene ese, y no esperar otro.
    if (freeTurns(await availabilityService.dayInput(boxId, date)).some((f) => overlap(f, slot)))
      throw conflict('Ese horario ya se liberó: cerrá esta ventana y reservalo.');
    const slots = span ? await busyFor(user, boxId, span) : [slot];
    if (!slots.length)
      throw conflict('Esos horarios ya no están ocupados: cerrá esta ventana y mirá la agenda.');
    await waitlistDao.add(who, slots);
    return { waiting: true, count: slots.length };
  }

  const mine = (user) => waitlistDao.findByUser(user._id);

  /** Lo que falla con un día o con una persona no deja a los demás sin su aviso, ni rompe lo que liberó el turno. */
  async function safely(what, fn) {
    try {
      return await fn();
    } catch (err) {
      logger.error({ err, ...what }, 'No se pudo avisar a la lista de espera');
      return null;
    }
  }

  /**
   * Quiénes esperaban algo que ahora está libre ese día: [{ entry, slots }], con los turnos que pisan lo que pidió. De
   * un día que todavía no se puede reservar no se avisa: sigue anotada, y le llega cuando se habilita (notifyOpened).
   * Tampoco de un box que se desactivó.
   */
  async function findFreed(boxId, date) {
    const waiting = await waitlistDao.findByBoxDate(boxId, date);
    if (!waiting.length) return [];
    const day = await availabilityService.dayInput(boxId, date);
    const { settings, now } = day;
    if (date > addDays(startOfWeek(now.date), (settings.bookingWeeksAhead ?? 8) * 7 + 6)) return [];
    const box = await boxDao.findById(boxId);
    if (!box?.active) return [];
    const free = freeTurns(day).map(({ start, end }) => ({ box, date, start, end }));
    return waiting
      .map((entry) => ({ entry, slots: free.filter((f) => overlap(f, entry)) }))
      .filter(({ slots }) => slots.length);
  }

  /** Un solo aviso con todo lo que se le liberó a esa persona (found, de findFreed), si todavía puede reservar. */
  async function notifyPerson(userId, found) {
    const freed = new Map(); // dos horarios que esperaba pueden ser ahora el mismo turno
    for (const { entry, slots } of found) {
      // Se borra primero: si dos liberaciones corren juntas, solo una avisa.
      if (!(await waitlistDao.claim(entry._id))) continue;
      for (const s of slots) freed.set(`${s.box._id}|${s.date}|${s.start}`, s);
    }
    if (!freed.size) return;
    const user = await userDao.findById(userId);
    if (user?.status !== 'aprobado') return;
    const slots = [...freed.values()].sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    const [first] = slots;
    await notifier.notify(
      user,
      ...(slots.length > 1
        ? seLiberaronHorarios(user, slots)
        : seLiberoHorario(user, first.box, first.date, first)),
    );
  }

  /**
   * Avisa a quienes esperaban un horario que ahora tiene un turno libre que lo pisa (notifyWaitlist de la demo). days:
   * [{ box, date }], lo que se liberó junto: a cada persona le llega un solo aviso con todo. Cada espera avisa una vez.
   */
  async function notifyFreed(days) {
    const found = [];
    for (const { box, date } of days)
      found.push(...((await safely({ box, date }, () => findFreed(box, date))) ?? []));
    for (const [user, own] of Map.groupBy(found, ({ entry }) => String(entry.user)))
      await safely({ user }, () => notifyPerson(user, own));
  }

  /**
   * Para el hook: nunca rompe la operación que liberó el turno. freed: el día o, al quitar un bloqueo de todas las
   * semanas, una función que dice si ese día quedó libre: se avisa en cada uno que alguien espera, de hoy en adelante.
   */
  const onSlotFreed = (box, freed) =>
    safely({ box, freed }, async () => {
      const dates =
        typeof freed === 'function'
          ? (await waitlistDao.findDates(box, availabilityService.now().date)).filter(freed)
          : [freed];
      await notifyFreed(dates.map((date) => ({ box, date })));
    });

  /**
   * Una pasada por todo lo que alguien espera, una vez por día: avisa lo que se había liberado cuando esa semana todavía
   * no se podía reservar, o si se abrió un día que estaba cerrado.
   */
  const notifyOpened = async () => notifyFreed(await waitlistDao.findDays(availabilityService.now().date));

  return { toggle, mine, notifyOpened, onSlotFreed, onSlotsFreed: notifyFreed };
}
