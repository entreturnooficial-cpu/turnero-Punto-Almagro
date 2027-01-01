import { isPast, today } from '../../../shared/utils/format.js';

export const isHoliday = (data) => Boolean(data?.closedReason?.startsWith('Feriado'));

/**
 * Cómo viene un día, para la tira de días y el mes: cuántos turnos libres quedan (free) de cuántos (total), qué parte
 * del día es (pct) y cómo decirlo (text). Los que todavía no se pueden reservar (locked) no cuentan como libres.
 */
export function dayInfo(data) {
  if (!data) return { free: 0, total: 0, pct: 0, text: '', closed: false, dim: false };
  const items = Object.values(data.boxes).flat();
  const open = items.filter((it) => it.kind === 'libre' && !it.past);
  const free = open.filter((it) => !it.locked).length;
  const total = items.filter((it) => it.kind !== 'hueco').length;
  const closed = total === 0;
  const past = data.date < today();
  // Terminado: lo que queda del día es un turno que ya empezó y no tomó nadie.
  const left = items.filter((it) => !isPast(data.date, it.end));
  const over = past || left.every((it) => it.kind === 'libre' && it.past);

  let text = `${free} ${free === 1 ? 'libre' : 'libres'}`;
  if (closed) text = isHoliday(data) ? 'Feriado' : 'Cerrado';
  else if (past) text = 'Pasado';
  else if (over) text = 'Terminado';
  else if (!free) text = open.length ? 'Todavía no' : 'Completo';

  return {
    free,
    total,
    pct: closed || past ? 0 : Math.round((free / total) * 100),
    text,
    closed,
    dim: closed || past || !free,
  };
}
