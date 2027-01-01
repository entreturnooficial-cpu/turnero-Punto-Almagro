/* Los días que cierra la administradora: cómo se nombran y cuándo vuelve a atender. */
import {
  addDays,
  daysBetween,
  fmtDateShort,
  startOfWeek,
  today,
  weekday,
} from '../../../shared/utils/format.js';

export const MAX_CLOSED = 200; // días seguidos, como en el servidor
const FAR = 120; // hasta cuántos días después se busca cuándo vuelve, como en el servidor

/** «Mar 8/12», y con el año si no es el actual. */
export const dayLabel = (date) =>
  `${fmtDateShort(date)}${date.slice(0, 4) === today().slice(0, 4) ? '' : `/${date.slice(0, 4)}`}`;

/** «el lun 4/1» o «del lun 4/1 al sáb 23/1» */
export const spanText = ({ from, to }) =>
  (from === to ? `el ${dayLabel(from)}` : `del ${dayLabel(from)} al ${dayLabel(to)}`).toLowerCase();

export const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

export const isWithin = (date, { from, to }) => from <= date && date <= to;

/** Los días que ya cerró y que se pisan con esos (except: el cierre que se está cambiando), o undefined. */
export const clashOf = (closures, { from, to }, except = null) =>
  closures.find((x) => x.id !== except && x.to >= today() && x.from <= to && from <= x.to);

/** Qué está mal en las fechas que eligió, o ''. editing: el cierre que está cambiando, si es uno que ya tenía. */
export function wrongDates({ from, to }, editing = null) {
  if (!from) return 'Elegí desde qué día cerrás.';
  if (to < from) return 'El último día tiene que ser el mismo que el primero o uno posterior.';
  if (to < today()) return `Esos días ya pasaron.${editing ? ' Si ya atendés, tocá «Volver a abrir».' : ''}`;
  if (daysBetween(from, to) >= MAX_CLOSED)
    return `Revisá las fechas: se cierran hasta ${MAX_CLOSED} días seguidos.`;
  return '';
}

/**
 * El primer día que se atiende después de esa fecha, o null si no hay ninguno cerca: la misma cuenta que hace el servidor
 * (utils/closures.util.js). holidays: los feriados del próximo año. without: el cierre que se está cambiando, que no cuenta.
 */
export function backAfter(date, settings, holidays = [], without = null) {
  const { openDays, openHolidays = [], closedDates = [], closures = [] } = settings;
  const isShut = (day) =>
    !openDays.includes(weekday(day)) ||
    closedDates.includes(day) ||
    closures.some((x) => x.id !== without && isWithin(day, x)) ||
    (holidays.some((h) => h.date === day) && !openHolidays.includes(day));
  for (let i = 1; i <= FAR; i++) if (!isShut(addDays(date, i))) return addDays(date, i);
  return null;
}

/** Desde cuándo se ve el cartel: desde que esas fechas se pueden reservar. */
export const shownFrom = (from, settings) =>
  addDays(startOfWeek(from), -7 * (settings.bookingWeeksAhead ?? 8));
