/*
 * Reglas de la agenda, sin base de datos (portadas de dayItems/quote/isSlotFree de demo/js/store.js).
 * Lo que ve cada uno (la privacidad) está en DTOs/agenda-item.dto.js.
 * Todo recibe los datos ya filtrados por box y día, más `now` = localNow().
 */
import { isPast, overlap } from './time.util.js';
import { isOpenDay } from './holidays.util.js';

/**
 * Precio por hora de un box: el propio, si la administradora le puso uno; si no, `fallback`
 * (el de la categoría de la profesional, o el general de los ajustes).
 */
export const priceForBox = (box, fallback) =>
  Number.isFinite(box?.pricePerHour) ? box.pricePerHour : fallback;

/** Las horas de una máquina en un turno: las que se alquiló aparte o, si no dice, todo el turno. */
export const machineSpan = (turn, m) =>
  Number.isFinite(m.start) && Number.isFinite(m.end)
    ? { start: m.start, end: m.end }
    : { start: turn.start, end: turn.end };

/** Lo que sale una máquina por esas horas. */
export const machinePrice = ({ start, end }, pricePerHour) => Math.round(((end - start) / 60) * pricePerHour);

/**
 * Precio de un rango: horas × precio por hora (el del box, o el de la categoría de la profesional,
 * o el general) más las máquinas, cada una por sus horas (las del turno, si no se alquiló por menos).
 * La seña es el porcentaje del total.
 */
export function quote(settings, start, end, { pricePerHour = settings.pricePerHour, machines = [] } = {}) {
  const hours = (end - start) / 60;
  const total = machines.reduce(
    (sum, m) => sum + machinePrice(machineSpan({ start, end }, m), m.pricePerHour),
    Math.round(hours * pricePerHour),
  );
  return { hours, total, deposit: Math.round((total * settings.depositPct) / 100) };
}

/**
 * Franjas de un box en un día:
 *  - 'reserva' → turno tomado (reservations ya viene solo con las activas)
 *  - 'bloqueo' → horario que usa Yanina
 *  - 'libre'   → turno disponible, de la grilla fija o un rato publicado aparte (extra). Un día cerrado
 *                (feriado, por ejemplo) no tiene grilla, pero sí los ratos que ella publique.
 *  - 'hueco'   → (solo con gaps) rato sin turno ni bloqueo que todavía no está publicado
 */
export function buildDayItems({
  settings: s,
  date,
  reservations = [],
  blocks = [],
  windows = [],
  now,
  gaps = false,
}) {
  const open = isOpenDay(s, date);
  const occupied = [
    ...reservations.map((r) => ({ kind: 'reserva', start: r.start, end: r.end, ref: r })),
    ...blocks.map((b) => ({ kind: 'bloqueo', start: b.start, end: b.end, ref: b })),
  ];

  const candidates = [];
  if (open) {
    const dur = s.slotHours * 60;
    for (let t = s.openMin; t + dur <= s.closeMin; t += dur)
      candidates.push({ start: t, end: t + dur, extra: false });
  }
  for (const w of windows) candidates.push({ start: w.start, end: w.end, extra: true, ref: w });

  const free = [];
  for (const c of candidates) {
    if (occupied.some((o) => overlap(o, c)) || free.some((f) => overlap(f, c))) continue;
    free.push({ kind: 'libre', past: isPast(date, c.start, now), ...c });
  }

  const items = [...occupied, ...free];
  if (gaps && open) {
    const sorted = [...items].sort((a, b) => a.start - b.start);
    let cursor = s.openMin;
    const holes = [];
    for (const it of sorted) {
      if (it.start > cursor) holes.push({ start: cursor, end: Math.min(it.start, s.closeMin) });
      cursor = Math.max(cursor, it.end);
    }
    if (cursor < s.closeMin) holes.push({ start: cursor, end: s.closeMin });
    holes
      .filter((g) => g.end - g.start >= 30 && !isPast(date, g.start, now))
      .forEach((g) => items.push({ kind: 'hueco', ...g }));
  }
  return items.sort((a, b) => a.start - b.start);
}

/** ¿Ese turno exacto está libre y por venir? (lo que se puede reservar) */
export function isSlotFree(dayInput, start, end) {
  return buildDayItems(dayInput).some(
    (i) => i.kind === 'libre' && !i.past && i.start === start && i.end === end,
  );
}

/** ¿El rango no pisa nada (ni reservas, ni bloqueos, ni turnos libres)? Para publicar un rato libre. */
export function isFreeRange(dayInput, start, end) {
  return !buildDayItems(dayInput).some((i) => overlap(i, { start, end }));
}
