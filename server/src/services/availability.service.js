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
import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { MAX_AGENDA_DAYS } from '../utils/constants/reservation.constants.js';
import { badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';

export function createAvailabilityService({ settingsService, clock = () => new Date(), hooks = {} }) {
  const now = () => localNow(clock());
  const slotFreed = (boxId, date) => hooks.slotFreed?.(boxId, date);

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
   * Agenda de varios días con los boxes activos, filtrada según quién mira. `pricePerHour` es el
   * precio por hora de quien mira (el de su categoría, si tiene; si no, el general). Un box con
   * precio propio se cobra a ese precio a todas, salvo a quien tenga uno arreglado (`agreedPrice`): la
   * página arma el de cada box con los tres (lo muestra en la portada y en la página del box), igual que
   * en el precio de cada horario.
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
    // Precio de la categoría de quien mira y hasta cuándo puede reservar.
    let pricePerHour = settings.pricePerHour;
    if (!isAdmin && viewer.category) {
      const category = await catalogDao.findCategory(viewer.category);
      if (category) pricePerHour = category.pricePerHour;
    }
    const agreedPrice = isAdmin ? null : (viewer.agreedPrice ?? null);
    const lastBookable = addDays(startOfWeek(current.date), (settings.bookingWeeksAhead ?? 8) * 7 + 6);

    const days = [];
    for (let i = 0; i <= span; i++) {
      const date = addDays(from, i);
      const byBox = {};
      for (const box of boxes) {
        const k = key(box._id, date);
        const boxPrice = priceForBox(box, pricePerHour, agreedPrice);
        const items = buildDayItems({
          settings,
          date,
          reservations: rByDay.get(k) ?? [],
          blocks: bByDay.get(k) ?? [],
          windows: wByDay.get(k) ?? [],
          now: current,
          gaps: isAdmin,
        });
        byBox[box._id] = items.map((it) => {
          const v = new AgendaItemDto(it, viewer, settings, {
            pricePerHour: boxPrice,
            locked: !isAdmin && date > lastBookable,
          });
          if (v.kind === 'ocupado' && waiting.has(`${k}|${v.start}|${v.end}`)) v.waiting = true;
          return v;
        });
      }
      days.push({
        date,
        open: isOpenDay(settings, date),
        closedReason: closedReason(settings, date),
        boxes: byBox,
      });
    }
    return { from, to, today: current.date, boxes, days, pricePerHour, agreedPrice };
  }

  /**
   * Para Ajustes: los feriados del próximo año y cuántas reservas activas hay en cada fecha (cerrar un día no
   * cancela las que ya están: ella las tiene que ver para cambiarlas o cancelarlas).
   */
  async function holidays() {
    const from = now().date;
    const to = addDays(from, 365);
    const booked = {};
    for (const r of await reservationDao.findActiveInRange(from, to, clock()))
      booked[r.date] = (booked[r.date] ?? 0) + 1;
    return { holidays: holidaysBetween(from, to), booked };
  }

  async function activeBox(boxId) {
    const box = await boxDao.findById(boxId);
    if (!box || !box.active) throw notFound('No encontramos ese consultorio.');
    return box;
  }

  /**
   * Bloquear un horario (RF06), en uno o varios boxes, un día o todas las semanas (weekly: desde
   * date, todos los mismos días). Quita los ratos publicados que pisa ese día y los devuelve para
   * poder deshacer. Si choca con una reserva, no bloquea nada.
   */
  async function addBlock({ boxId, boxIds, date, start, end, note = '', weekly = false }) {
    if (end <= start) throw badRequest('La hora de fin tiene que ser posterior a la de inicio.');
    const ids = [...new Set((boxIds?.length ? boxIds : [boxId]).map(String))];
    for (const id of ids) await activeBox(id);
    return availabilityDao.withBoxDayLocks(
      ids.map((id) => ({ boxId: id, date })),
      async (session) => {
        for (const id of ids) {
          const clashes = weekly
            ? (await reservationDao.findActiveFromDate(id, date, start, end, clock(), session)).filter(
                (r) => weekday(r.date) === weekday(date),
              )
            : [await reservationDao.findActiveClash(id, date, start, end, clock(), session)].filter(Boolean);
          if (clashes.length) {
            const c = clashes[0];
            throw conflict(
              `El ${fmtDateShort(c.date)} en ese horario hay una reserva de ${c.tenant?.name ?? 'un profesional'} (${range(c.start, c.end)}). Cancelala o cambiala de día primero.`,
            );
          }
          const blocks = await availabilityDao.findBlocks(id, date, session);
          const weeklyBlocks = weekly ? await availabilityDao.findWeeklyBlocks(id, session) : [];
          const sameWeekday = weeklyBlocks.filter((b) => b.weekday === weekday(date));
          if ([...blocks, ...sameWeekday].some((b) => overlap(b, { start, end }))) {
            throw conflict('Ya tenés ese horario bloqueado.');
          }
        }
        const created = [];
        let removed = [];
        for (const id of ids) {
          const windows = await availabilityDao.findWindows(id, date, session);
          const gone = windows.filter((w) => overlap(w, { start, end }));
          if (gone.length)
            await availabilityDao.deleteWindows(
              gone.map((w) => w._id),
              session,
            );
          removed = removed.concat(gone);
          const replacedWindows = gone.map((w) => ({ start: w.start, end: w.end }));
          created.push(
            await availabilityDao.createBlock(
              weekly
                ? {
                    box: id,
                    recurring: true,
                    weekday: weekday(date),
                    fromDate: date,
                    start,
                    end,
                    note,
                    replacedWindows,
                  }
                : { box: id, date, start, end, note, replacedWindows },
              session,
            ),
          );
        }
        return { block: created[0], blocks: created, removed };
      },
    );
  }

  /**
   * Quitar un bloqueo. Con undo, además vuelve a publicar los ratos libres que había quitado.
   * De un bloqueo semanal: scope 'day' libera solo ese día (date); 'all' lo quita de todas las semanas.
   */
  async function removeBlock(id, { undo = false, scope = 'all', date } = {}) {
    const found = await availabilityDao.findBlockById(id);
    if (!found) throw notFound('Ese bloqueo ya no existe.');
    if (found.recurring && scope === 'day') {
      if (!date) throw badRequest('Indicá qué día querés liberar.');
      await availabilityDao.withBoxDayLocks([{ boxId: found.box, date }], (session) =>
        availabilityDao.addBlockException(id, date, session),
      );
      await slotFreed(found.box, date);
      return { block: found, restored: [] };
    }
    const lockDate = found.date ?? found.fromDate;
    const restored = await availabilityDao.withBoxDayLocks(
      [{ boxId: found.box, date: lockDate }],
      async (session) => {
        const block = await availabilityDao.deleteBlock(id, session);
        if (!block) throw notFound('Ese bloqueo ya no existe.');
        if (!undo || !block.replacedWindows.length) return [];
        return availabilityDao.createWindows(
          block.replacedWindows.map((w) => ({ box: block.box, date: lockDate, start: w.start, end: w.end })),
          session,
        );
      },
    );
    await slotFreed(found.box, lockDate);
    return { block: found, restored };
  }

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

  return { now, dayInput, activeBox, getAgenda, holidays, addBlock, removeBlock, addWindow, removeWindow };
}
