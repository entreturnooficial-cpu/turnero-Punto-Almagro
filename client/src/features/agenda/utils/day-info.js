import { isPast, today } from '../../../shared/utils/format.js';

export const isHoliday = (data) => Boolean(data?.closedReason?.startsWith('Feriado'));
/** Por qué está cerrado ese día, si hay algo para contar: qué feriado es, o el cartel que puso la administradora. */
export const reasonOf = (data) => (data?.closedReason === 'Cerrado' ? null : (data?.closedReason ?? null));

/**
 * Cómo viene un día, para la tira de días y el mes: cuántos turnos libres quedan (free) de cuántos (total), qué parte
 * del día es (pct) y cómo decirlo (text). Los que todavía no se pueden reservar (locked) no cuentan como libres. closed: no
 * hay nada ese día; shut: no se atiende, aunque queden turnos de antes.
 */
export function dayInfo(data) {
  if (!data) return { free: 0, total: 0, pct: 0, text: '', closed: false, shut: false, dim: false };
  const items = Object.values(data.boxes).flat();
  const open = items.filter((it) => it.kind === 'libre' && !it.past);
  const free = open.filter((it) => !it.locked).length;
  const total = items.filter((it) => it.kind !== 'hueco').length;
  const closed = total === 0;
  const past = data.date < today();
  // Terminado: lo que queda del día es un turno que ya empezó y no tomó nadie.
  const left = items.filter((it) => !isPast(data.date, it.end));
  const over = past || left.every((it) => it.kind === 'libre' && it.past);

  const why = isHoliday(data) ? 'Feriado' : 'Cerrado';
  let text = `${free} ${free === 1 ? 'libre' : 'libres'}`;
  if (closed) text = why;
  else if (past) text = 'Pasado';
  else if (over) text = 'Terminado';
  // Un feriado o un día que cerró ella, con turnos de antes: no es que se haya llenado.
  else if (!free) text = open.length ? 'Todavía no' : data.closedReason ? why : 'Completo';

  return {
    free,
    total,
    pct: closed || past ? 0 : Math.round((free / total) * 100),
    text,
    closed,
    shut: text === why,
    dim: closed || past || !free,
  };
}
