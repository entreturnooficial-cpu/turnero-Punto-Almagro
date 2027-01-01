import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { waitlistDao } from '../DAO/mongo/waitlist-mongo.dao.js';
import { AgendaItemDto } from '../DTOs/agenda-item.dto.js';
import { buildDayItems, isFreeRange, priceForBox } from '../utils/agenda.util.js';
import {
  addDays,
  daysBetween,
  fmtDateShort,
  isPast,
  localNow,
  overlap,
  range,
  startOfWeek,
  weekday,
} from '../utils/time.util.js';
import { closedReason, holidaysBetween, isOpenDay } from '../utils/holidays.util.js';
import { MAX_AGENDA_DAYS } from '../utils/constants/reservation.constants.js';
import { badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';

export function createAvailabilityService({ settingsService, clock = () => new Date(), hooks = {} }) {
  const now = () => localNow(clock());
  const slotFreed = (boxId, freed) => hooks.slotFreed?.(boxId, freed);

  /** Datos de un box en un día, para las reglas de utils/agenda.util.js. */
  async function dayInput(boxId, date, { session = null, settings } = {}) {
    const [s, reservations, blocks, windows] = await Promise.all([
      settings ?? settingsService.get(),
      reservationDao.findActiveByBoxDate(boxId, date, clock(), session),
      availabilityDao.findBlocks(boxId, date, session),
      availabilityDao.findWindows(boxId, date, session),
    ]);
    return { settings: s, date, reservations, blocks, windows, now: now() };
  }

  /**
   * Agenda de varios días con los boxes activos, filtrada según quién mira. Cada box tiene su precio por hora,
   * igual para todas, salvo para quien tenga uno arreglado (`agreedPrice`): la página lo muestra en la portada y
   * en la página del box, igual que en el precio de cada horario.
   */
  async function getAgenda(viewer, from, to) {
    const span = daysBetween(from, to);
    if (span < 0) throw badRequest('La fecha final tiene que ser posterior a la inicial.');
    if (span >= MAX_AGENDA_DAYS) throw badRequest(`Pedí como máximo ${MAX_AGENDA_DAYS} días.`);
    const isAdmin = viewer.role === 'admin';

    const [settings, boxes, reservations, blocks, windows, waitlist] = await Promise.all([
      settingsService.get(),
      boxDao.findAll(),
      reservationDao.findActiveInRange(from, to, clock(), { withTenant: isAdmin }),
      availabilityDao.findBlocksInRange(from, to),
      availabilityDao.findWindowsInRange(from, to),
      isAdmin ? [] : waitlistDao.findByUserInRange(viewer._id, from, to),
    ]);

    const key = (boxId, date) => `${boxId}|${date}`;
    const group = (list) => {
      const m = new Map();
      for (const x of list) {
        const k = key(x.box, x.date);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(x);
      }
      return m;
    };
    const [rByDay, bByDay, wByDay] = [group(reservations), group(blocks), group(windows)];
    // Horarios ocupados en los que este inquilino pidió "Avisame si se libera".
    const waiting = new Set(waitlist.map((e) => `${key(e.box, e.date)}|${e.start}|${e.end}`));
    const current = now();
    // Su precio arreglado y hasta cuándo puede reservar.
    const agreedPrice = isAdmin ? null : (viewer.agreedPrice ?? null);
    const lastBookable = addDays(startOfWeek(current.date), (settings.bookingWeeksAhead ?? 8) * 7 + 6);

    const days = [];
    for (let i = 0; i <= span; i++) {
      const date = addDays(from, i);
      const open = isOpenDay(settings, date);
      const byBox = {};
      for (const box of boxes) {
        const k = key(box._id, date);
        const boxPrice = priceForBox(box, settings.pricePerHour, agreedPrice);
        const published = wByDay.get(k) ?? [];
        const items = buildDayItems({
          settings,
          date,
          reservations: rByDay.get(k) ?? [],
          blocks: bByDay.get(k) ?? [],
          windows: published,
          now: current,
          gaps: isAdmin,
        });
        // En un día cerrado, un turno de otra no es un horario «ocupado»: aunque lo cancele, no se va a poder reservar. Sí
        // lo es un rato que se había publicado aparte (los que tapó un bloqueo semanal son los de su primer día).
        const isOffered = ({ ref, ...it }) => {
          const covered = ref.recurring && ref.fromDate !== date ? [] : (ref.replacedWindows ?? []);
          return open || [...published, ...covered].some((w) => overlap(w, it));
        };
        byBox[box._id] = items.flatMap((it) => {
          const v = new AgendaItemDto(it, viewer, settings, {
            pricePerHour: boxPrice,
            locked: !isAdmin && date > lastBookable,
          });
          if (v.kind !== 'ocupado') return v;
          if (waiting.has(`${k}|${v.start}|${v.end}`)) v.waiting = true;
          return isOffered(it) ? v : [];
        });
      }
      days.push({
        date,
        open,
        closedReason: closedReason(settings, date),
        boxes: byBox,
      });
    }
    return { from, to, today: current.date, boxes, days, agreedPrice };
  }

  /**
   * Para Ajustes: los feriados del próximo año y, en cada fecha, cuántas reservas activas hay (booked) y cuántos horarios
   * extra publicados que nadie reservó (published). Cerrar un día no cancela las reservas ni saca esos horarios: ella los
   * tiene que ver para resolverlos. No cuenta lo de hoy que ya empezó: eso no se cambia ni se cancela.
   */
  async function holidays() {
    const current = now();
    const from = current.date;
    const to = addDays(from, 365);
    const [boxes, reservations, blocks, windows] = await Promise.all([
      boxDao.findAll(),
      reservationDao.findActiveInRange(from, to, clock()),
      availabilityDao.findBlocksInRange(from, to),
      availabilityDao.findWindowsInRange(from, to),
    ]);
    const perDay = (list) => {
      const count = {};
      for (const { date } of list) count[date] = (count[date] ?? 0) + 1;
      return count;
    };
    const active = new Set(boxes.map((b) => String(b._id)));
    const isTaken = (w) =>
      [...reservations, ...blocks].some(
        (x) => x.date === w.date && String(x.box) === String(w.box) && overlap(x, w),
      );
    return {
      holidays: holidaysBetween(from, to),
      booked: perDay(reservations.filter((r) => !isPast(r.date, r.start, current))),
      published: perDay(
        windows.filter((w) => active.has(String(w.box)) && !isPast(w.date, w.start, current) && !isTaken(w)),
      ),
    };
  }

  async function activeBox(boxId) {
    const box = await boxDao.findById(boxId);
    if (!box || !box.active) throw notFound('No encontramos ese consultorio.');
    return box;
  }

  /* ---------- Bloqueos ---------- */

  const bookedBy = (r) =>
    conflict(
      `El ${fmtDateShort(r.date)} en ese horario hay una reserva de ${r.tenant?.name ?? 'un profesional'} (${range(r.start, r.end)}). Cancelala o cambiala de día primero.`,
    );
  const alreadyBlocked = () => conflict('Ya tenés ese horario bloqueado.');
  const blockGone = () => notFound('Ese bloqueo ya no existe.');

  /**
   * Guarda un bloqueo que empieza en date. Los ratos publicados que pisa ese día se quitan (gone) y quedan anotados en él:
   * al sacarlo se vuelven a publicar.
   */
  async function putBlock(data, date, session) {
    const covered = (w) => !data.exceptions?.includes(date) && overlap(w, data);
    const gone = (await availabilityDao.findWindows(data.box, date, session)).filter(covered);
    if (gone.length)
      await availabilityDao.deleteWindows(
        gone.map((w) => w._id),
        session,
      );
    const replacedWindows = gone.map((w) => ({ start: w.start, end: w.end }));
    return { block: await availabilityDao.createBlock({ ...data, replacedWindows }, session), gone };
  }

  /** Vuelve a publicar los ratos que tapaba un bloqueo, menos los que se pisan con otro publicado después. */
  async function republish(boxId, date, windows, session) {
    if (!windows.length) return [];
    const published = await availabilityDao.findWindows(boxId, date, session);
    const back = windows.filter((w) => !published.some((p) => overlap(p, w)));
    if (!back.length) return [];
    return availabilityDao.createWindows(
      back.map((w) => ({ box: boxId, date, start: w.start, end: w.end })),
      session,
    );
  }

  /** Saca un bloqueo y vuelve a publicar lo que tapaba. */
  async function liftBlock(id, session) {
    const block = await availabilityDao.deleteBlock(id, session);
    if (!block) throw blockGone();
    return republish(block.box, block.date ?? block.fromDate, block.replacedWindows, session);
  }

  /** Un día no se puede bloquear si en ese horario (span) hay una reserva u otro bloqueo. */
  async function assertDayFree(boxId, date, span, session) {
    const clash = await reservationDao.findActiveClash(boxId, date, span.start, span.end, clock(), session);
    if (clash) throw bookedBy(clash);
    const blocks = await availabilityDao.findBlocks(boxId, date, session);
    if (blocks.some((b) => overlap(b, span))) throw alreadyBlocked();
  }

  /**
   * Lo mismo para todas las semanas desde date, menos los días de exceptions. Devuelve los datos del bloqueo, que se queda
   * con los sueltos que le quedan adentro: si no, habría dos encimados y al liberar uno el horario seguiría ocupado.
   */
  async function takeWeeks(box, { date, start, end, exceptions }, session) {
    const day = weekday(date);
    const booked = (
      await reservationDao.findActiveFromDate(box._id, date, start, end, clock(), session)
    ).filter((r) => weekday(r.date) === day && !exceptions.includes(r.date));
    // Un turno que ya terminó no lo frena: no se puede cancelar ni cambiar de día.
    const clash = booked.find((r) => !isPast(r.date, r.end, now()));
    if (clash) throw bookedBy(clash);
    const weekly = (await availabilityDao.findWeeklyBlocks(box._id, session)).filter(
      (b) => b.weekday === day,
    );
    if (weekly.some((b) => overlap(b, { start, end }))) throw alreadyBlocked();

    // Si el horario entero de ese día ya pasó, no lo toca: se sigue viendo el turno que hubo.
    const over = booked.filter((r) => isPast(r.date, end, now())).map((r) => r.date);
    const off = [...new Set([...exceptions, ...over])];
    const loose = (await availabilityDao.findLooseBlocks(box._id, date, start, end, session)).filter(
      (b) => weekday(b.date) === day && !off.includes(b.date),
    );
    const isInside = (b) => b.start >= start && b.end <= end;
    const crossed = loose.find((b) => !isInside(b) && !isPast(b.date, b.end, now()));
    if (crossed)
      throw conflict(
        `El ${fmtDateShort(crossed.date)} ya tenés un bloqueo en ${box.name} de ${range(crossed.start, crossed.end)} que se cruza con este horario. Liberalo primero.`,
      );
    const inside = loose.filter(isInside);
    for (const b of inside) await liftBlock(b._id, session);
    return {
      recurring: true,
      weekday: day,
      fromDate: date,
      exceptions: off,
      replacedBlocks: inside.map((b) => ({ date: b.date, start: b.start, end: b.end, note: b.note })),
    };
  }

  /**
   * Bloquear un horario (RF06), en uno o varios boxes, un día o todas las semanas (weekly: desde
   * date, todos los mismos días, menos los de exceptions). Quita los ratos publicados que pisa ese día y los
   * devuelve para poder deshacer. Si choca con una reserva, no bloquea nada.
   */
  async function addBlock({ boxId, boxIds, date, start, end, note = '', weekly = false, exceptions = [] }) {
    if (end <= start) throw badRequest('La hora de fin tiene que ser posterior a la de inicio.');
    const ids = [...new Set((boxIds?.length ? boxIds : [boxId]).map(String))];
    const boxes = [];
    for (const id of ids) boxes.push(await activeBox(id));
    return availabilityDao.withBoxDayLocks(
      ids.map((id) => ({ boxId: id, date })),
      async (session) => {
        const created = [];
        let removed = [];
        for (const box of boxes) {
          if (!weekly) await assertDayFree(box._id, date, { start, end }, session);
          const when = weekly ? await takeWeeks(box, { date, start, end, exceptions }, session) : { date };
          const { block, gone } = await putBlock({ box: box._id, start, end, note, ...when }, date, session);
          created.push(block);
          removed = removed.concat(gone);
        }
        return { block: created[0], blocks: created, removed };
      },
    );
  }

  /** ¿Queda algo para reservar en ese horario? No, si el día está cerrado, ya pasó o no llega a ser un turno. */
  async function hasTurn(boxId, date, span, session) {
    const items = buildDayItems(await dayInput(boxId, date, { session }));
    return items.some((i) => i.kind === 'libre' && !i.past && overlap(i, span));
  }

  /**
   * Quitar un bloqueo: los ratos publicados que tapaba se vuelven a publicar (restored). Con undo (se deshace recién
   * puesto), también vuelven los bloqueos sueltos con los que se quedó.
   * De un bloqueo semanal: scope 'day' libera solo ese día (date); 'all' lo quita de todas las semanas.
   * block: cómo estaba, para poder ponerlo de nuevo. free: si lo que liberó se puede reservar.
   */
  async function removeBlock(id, { undo = false, scope = 'all', date } = {}) {
    const found = await availabilityDao.findBlockById(id);
    if (!found) throw blockGone();
    const { box, recurring, exceptions } = found;
    if (recurring && scope === 'day') {
      if (!date) throw badRequest('Indicá qué día querés liberar.');
      const first = date === found.fromDate; // lo que tapaba ese día está anotado en el bloqueo
      const restored = await availabilityDao.withBoxDayLocks([{ boxId: box, date }], async (session) => {
        const block = await availabilityDao.addBlockException(id, date, session, { forget: first });
        if (!block) throw blockGone();
        return first ? republish(box, date, found.replacedWindows, session) : [];
      });
      await slotFreed(box, date);
      return { block: found, restored };
    }
    const day = found.date ?? found.fromDate;
    const result = await availabilityDao.withBoxDayLocks([{ boxId: box, date: day }], async (session) => {
      const restored = await liftBlock(id, session);
      if (undo)
        for (const b of found.replacedBlocks.filter((x) => !exceptions.includes(x.date)))
          await putBlock({ box, date: b.date, start: b.start, end: b.end, note: b.note }, b.date, session);
      return { restored, ...(!recurring && { free: await hasTurn(box, day, found, session) }) };
    });
    const isFreed = (d) => d >= day && weekday(d) === found.weekday && !exceptions.includes(d);
    await slotFreed(box, recurring ? isFreed : day);
    return { block: found, ...result };
  }

  /** Deshacer "Liberar solo este día": vuelve a estar bloqueado como los demás, si nadie lo reservó en el medio. */
  async function blockDayAgain(id, date) {
    const found = await availabilityDao.findBlockById(id);
    if (!found?.recurring) throw blockGone();
    return availabilityDao.withBoxDayLocks([{ boxId: found.box, date }], async (session) => {
      await assertDayFree(found.box, date, found, session);
      const block = await availabilityDao.removeBlockException(id, date, session);
      if (!block) throw blockGone();
      return block;
    });
  }

  /* ---------- Ratos libres ---------- */

  /** Publicar un rato libre (RF07). */
  async function addWindow({ boxId, date, start, end }) {
    if (end <= start) throw badRequest('La hora de fin tiene que ser posterior a la de inicio.');
    if (isPast(date, start, now())) throw badRequest('Ese horario ya pasó.');
    await activeBox(boxId);
    const win = await availabilityDao.withBoxDayLocks([{ boxId, date }], async (session) => {
      const input = await dayInput(boxId, date, { session });
      if (!isFreeRange(input, start, end)) {
        throw conflict('Ese horario se superpone con un turno disponible, una reserva o un horario tuyo.');
      }
      return availabilityDao.createWindow({ box: boxId, date, start, end }, session);
    });
    await slotFreed(boxId, date);
    return win;
  }

  async function removeWindow(id) {
    const win = await availabilityDao.deleteWindow(id);
    if (!win) throw notFound('Ese rato libre ya no existe.');
  }

  return {
    now,
    dayInput,
    activeBox,
    getAgenda,
    holidays,
    addBlock,
    removeBlock,
    blockDayAgain,
    addWindow,
    removeWindow,
  };
}
