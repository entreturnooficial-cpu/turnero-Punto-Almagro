const HOUR = 60;
const overlap = (a, b) => a.start < b.end && b.start < a.end;
const isSame = (a, b) => a.start === b.start && a.end === b.end;

/**
 * El turno partido de a una hora (la última puede ser más corta), con el estado de cada una:
 * 'mine' (ya la alquiló para este turno), 'busy' (la tiene otra profesional), 'past' o 'free'.
 */
export function splitHours({ start, end, busy = [], mine = [], passed = 0 }) {
  const stateOf = (hour) => {
    if (mine.some((x) => overlap(x, hour))) return 'mine';
    if (busy.some((x) => overlap(x, hour))) return 'busy';
    return hour.start < passed ? 'past' : 'free';
  };
  return Array.from({ length: Math.ceil((end - start) / HOUR) }, (_, i) => {
    const hour = { start: start + i * HOUR, end: Math.min(start + (i + 1) * HOUR, end) };
    return { ...hour, state: stateOf(hour) };
  });
}

/**
 * Lo que queda elegido ({ start, end }, o null) al tocar una hora libre. Siempre son horas seguidas y libres:
 *  - tocar otra hora estira lo elegido hasta ahí, si en el medio está todo libre;
 *  - si no, se empieza de nuevo desde la que tocó, ya con el mínimo que se alquila: para adelante, para atrás o, si así
 *    no entra, el rato que la incluya (con el mínimo igual al turno, el turno entero);
 *  - tocar otra vez lo mismo lo saca.
 * min: el mínimo en minutos.
 */
export function pickHours(hours, picked, hour, min = HOUR) {
  const isFree = (span) =>
    span.start >= hours[0].start &&
    span.end <= hours.at(-1).end &&
    hours.every((h) => h.state === 'free' || !overlap(h, span));

  if (picked && !overlap(picked, hour)) {
    const stretched = {
      start: Math.min(picked.start, hour.start),
      end: Math.max(picked.end, hour.end),
    };
    if (isFree(stretched)) return stretched;
  }
  const alone = { start: hour.start, end: hour.end };
  const length = Math.max(min, hour.end - hour.start);
  const starts = [hour.start, hour.end - length];
  for (let start = hour.start - HOUR; start > hour.end - length; start -= HOUR) starts.push(start);
  const fresh = starts.map((start) => ({ start, end: start + length })).find(isFree) ?? alone;
  return picked && isSame(picked, fresh) ? null : fresh;
}
