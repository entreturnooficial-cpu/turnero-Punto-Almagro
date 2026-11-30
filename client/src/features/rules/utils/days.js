import { DAYS } from '../../../shared/utils/format.js';

const weekPos = (d) => (d + 6) % 7;

/** "Lunes a sábado", "Lunes a viernes y domingo": junta los días seguidos (de lunes a domingo). */
export function daysLabel(openDays) {
  const sorted = [...new Set(openDays)].sort((a, b) => weekPos(a) - weekPos(b));
  const runs = [];
  for (const d of sorted) {
    const last = runs.at(-1);
    if (last && weekPos(d) === weekPos(last.at(-1)) + 1) last.push(d);
    else runs.push([d]);
  }
  const parts = runs.flatMap((r) =>
    r.length >= 3 ? [`${DAYS[r[0]]} a ${DAYS[r.at(-1)].toLowerCase()}`] : r.map((d) => DAYS[d]),
  );
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : (parts[0] ?? '');
  return text.charAt(0) + text.slice(1).toLowerCase();
}
