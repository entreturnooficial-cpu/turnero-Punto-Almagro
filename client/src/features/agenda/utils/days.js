import { isPast, shortRange, today } from '../../../shared/utils/format.js';

export const isHoliday = (day) => Boolean(day?.closedReason?.startsWith('Feriado'));
/** El color de cada box, por su lugar en la lista. */
export const boxVar = (i) => ({ '--box': `var(--box${(i % 3) + 1})` });

/**
 * Cómo viene un día, para la tira de días y el mes: cuántos turnos libres quedan, qué parte del día es (pct)
 * y qué decir. Los que están más allá de hasta cuándo se puede reservar (locked) no cuentan como libres.
 */
export function dayInfo(data, date) {
  if (!data) return { free: 0, pct: 0, text: '', dim: false, closed: false };
  const t = today();
  let free = 0;
  let locked = 0;
  let total = 0;
  let ahead = 0; // bloques que todavía no terminaron
  for (const it of Object.values(data.boxes ?? {}).flat()) {
    if (it.kind === 'libre' && !it.past) {
      if (it.locked) locked++;
      else free++;
    }
    if (it.kind !== 'hueco') total++;
    if (!isPast(date, it.end)) ahead++;
  }
  const past = date < t;
  const closed = total === 0;
  let text = `${free} ${free === 1 ? 'libre' : 'libres'}`;
  if (closed) text = isHoliday(data) ? 'Feriado' : 'Cerrado';
  else if (past) text = 'Pasado';
  else if (date === t && ahead === 0) text = 'Terminado';
  else if (!free) text = locked ? 'Todavía no' : 'Completo';
  return {
    free,
    pct: total && !past ? Math.round((free / total) * 100) : 0,
    text,
    dim: closed || past || free === 0,
    closed,
  };
}

/** Los turnos de un día que se muestran en el mes, por hora: pick elige cuáles y con qué texto. */
const collect = (data, boxes, pick) =>
  boxes
    .flatMap((box, i) =>
      (data?.boxes[box.id] ?? []).flatMap((it) => {
        const found = pick(it, box);
        if (!found) return [];
        return [
          {
            key: `${box.id}-${it.start}`,
            start: it.start,
            box: i,
            hours: shortRange(it.start, it.end),
            ...found,
          },
        ];
      }),
    )
    .sort((a, b) => a.start - b.start || a.box - b.box);

/** Lo que ve la profesional en cada día del mes: sus turnos. */
export const tenantEvents = (data, boxes) =>
  collect(
    data,
    boxes,
    (it, box) =>
      it.kind === 'reserva' &&
      it.mine && { text: box.name, tone: it.reservation?.status === 'pendiente_pago' ? 'pending' : 'mine' },
  );

/** Lo que ve la administradora: quién reservó y lo que usa ella. */
export const adminEvents = (data, boxes) =>
  collect(data, boxes, (it) => {
    if (it.kind === 'bloqueo') return { text: 'Vos', tone: 'block' };
    if (it.kind !== 'reserva') return null;
    return {
      text: it.reservation.tenant?.name?.split(' ')[0] ?? 'Reserva',
      tone: it.reservation.status === 'pendiente_pago' ? 'pending' : 'res',
    };
  });
