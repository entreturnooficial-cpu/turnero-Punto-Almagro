const overlap = (a, b) => a.start < b.end && b.start < a.end;

/**
 * El turno partido de a una hora (la última puede ser más corta) para elegir cuándo se usa la máquina.
 * state: 'free', 'busy' (la tiene otra), 'mine' (ya la alquiló para este turno) o 'past'.
 */
export function hourBlocks({ start, end, busy = [], mine = [], passed }) {
  const out = [];
  for (let t = start; t < end; t += 60) {
    const block = { start: t, end: Math.min(t + 60, end) };
    const hits = (list) => list.some((x) => overlap(x, block));
    const past = passed !== undefined && block.start < passed;
    out.push({ ...block, state: hits(mine) ? 'mine' : hits(busy) ? 'busy' : past ? 'past' : 'free' });
  }
  return out;
}

/**
 * Lo elegido al tocar una hora: siempre horas seguidas y libres. Tocar otra hora estira lo elegido hasta ahí;
 * tocar una de las elegidas empieza de nuevo desde esa, y tocar la única que había la saca (null).
 * min: lo mínimo que se alquila, en minutos.
 */
export function pickHours(blocks, current, block, min = 60) {
  const isFree = (r) =>
    r.start >= blocks[0].start &&
    r.end <= blocks.at(-1).end &&
    blocks.filter((b) => overlap(b, r)).every((b) => b.state === 'free');
  const inside = Boolean(current) && block.start >= current.start && block.end <= current.end;
  if (inside && current.end - current.start === block.end - block.start) return null;

  const options = [];
  if (current && !inside)
    options.push({ start: Math.min(current.start, block.start), end: Math.max(current.end, block.end) });
  if (block.end - block.start < min)
    options.push({ start: block.start, end: block.start + min }, { start: block.end - min, end: block.end });
  return options.find(isFree) ?? { start: block.start, end: block.end };
}
