import { fmtDateShort, isPast, relDays, shortRange } from '../../../shared/utils/format.js';
import { dayInfo } from './day-info.js';

/** La agenda con un solo box, para mirarla con las vistas de siempre. El box se acuerda de su lugar (y de su color). */
export function onlyBox(agenda, boxId) {
  if (!agenda) return agenda;
  const place = agenda.boxes.findIndex((b) => b.id === boxId);
  return {
    ...agenda,
    boxes: place < 0 ? [] : [{ ...agenda.boxes[place], place }],
    days: agenda.days.map((d) => ({ ...d, boxes: { [boxId]: d.boxes[boxId] ?? [] } })),
  };
}

/** "Hoy, 16 a 20 h" o "Sáb 2/1, 8 a 12 h" */
export const whenText = ({ date, start, end }) =>
  `${relDays(date) ?? fmtDateShort(date)}, ${shortRange(start, end)}`;

/** El próximo turno libre (useNextFree), en palabras. Sin nada mientras no se sabe. */
export const nextText = (next) => (next ? whenText(next) : next === null ? 'Sin lugar por ahora' : undefined);

/** Cuántas letras tiene la palabra más larga: con eso, un nombre largo se achica y no se parte. */
export const longestWord = (name) => Math.max(...name.split(/\s+/).map((word) => word.length));

export const canBook = (it) => it.kind === 'libre' && !it.past && !it.locked;

/**
 * Cómo vienen los próximos días de un box, para elegir en la portada: cada día con sus turnos libres (days, los primeros
 * siete), cuántos suman (free) y cuál es el primero que se puede reservar (next). booked: la primera reserva que no
 * terminó, para la administradora.
 */
export function outlook(agenda, boxId) {
  if (!agenda) return null;
  const all = onlyBox(agenda, boxId).days;
  const first = (is) => {
    for (const { date, boxes } of all) {
      const item = boxes[boxId].find((it) => is(it, date));
      if (item) return { ...item, date };
    }
    return null;
  };
  const days = all.slice(0, 7).map((d) => ({ date: d.date, ...dayInfo(d) }));
  return {
    days,
    free: days.reduce((sum, d) => sum + d.free, 0),
    next: first(canBook),
    booked: first((it, date) => it.kind === 'reserva' && !isPast(date, it.end)),
  };
}
