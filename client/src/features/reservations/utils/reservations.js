import { fmtDate, isPast, minToStr, range, shortRange } from '../../../shared/utils/format.js';

/** Una reserva que todavía ocupa el turno (la que espera el pago, solo mientras dura la retención). */
export function isActive(r, now = Date.now()) {
  if (r.status === 'confirmada') return true;
  return r.status === 'pendiente_pago' && new Date(r.holdUntil).getTime() > now;
}

/**
 * Lo que suman las reservas que todavía no se terminaron de pagar: las confirmadas con saldo y las
 * señadas que esperan el pago (mientras dura la retención), sin las máquinas alquiladas por horas, que ya se
 * pagaron enteras. Es lo que cuenta el tope de la seña, igual que el servidor.
 */
export function owedTotal(list, now = Date.now()) {
  return list
    .filter(
      (r) =>
        (r.status === 'confirmada' && r.paid < r.total) ||
        (r.status === 'pendiente_pago' && r.payType === 'sena' && (!r.holdUntil || isActive(r, now))),
    )
    .reduce(
      (sum, r) => sum + (r.total ?? 0) - (r.machines ?? []).reduce((a, m) => a + (m.amount ?? 0), 0),
      0,
    );
}

/** Estado para la etiqueta: suma "cumplida" y "venció el plazo de pago". */
export function statusKey(r, now = Date.now()) {
  if (r.fulfilled) return 'cumplida';
  if (r.status === 'pendiente_pago' && !isActive(r, now)) return 'vencida';
  return r.status;
}

/**
 * Próximas (activas y por venir), owing (las que ya pasaron y todavía deben el saldo, la más vieja
 * primero) e historial (el resto, lo más nuevo primero).
 */
export function splitReservations(list, now = Date.now()) {
  const upcoming = list
    .filter((r) => isActive(r, now) && !isPast(r.date, r.start))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const owing = list
    .filter((r) => r.status === 'confirmada' && r.balance > 0 && !upcoming.includes(r))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const rest = list
    .filter((r) => !upcoming.includes(r) && !owing.includes(r))
    .sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start);
  return { upcoming, owing, rest };
}

const METHOD = { mp: 'Mercado Pago', efectivo: 'Efectivo' };

/** "Seña · Mercado Pago", "Pago total · Efectivo" (lo cobró la administración), etc. */
export function payLabel(r) {
  if (r.byAdmin && r.paid === 0) return 'Cargada por la administración · a cobrar';
  return `${r.payType === 'total' ? 'Pago total' : 'Seña'} · ${METHOD[r.method] ?? r.method}${
    r.byAdmin ? ' · cargada por la administración' : ''
  }`;
}

/** "Box 1 · Martes 25 de noviembre · 08:00 a 12:00" */
export const reservationText = (r) =>
  `${r.box?.name ?? 'Box'} · ${fmtDate(r.date)} · ${range(r.start, r.end)}`;

/** "Sculp" si va por todo el turno, o "Sculp de 10 a 12 h" si se alquiló por horas. */
export const machineLabel = (m) => (m.amount ? `${m.name} de ${shortRange(m.start, m.end)}` : m.name);

/** Link para agregar el turno al Google Calendar de la inquilina. */
export function gcalUrl(r) {
  const stamp = (min) => `${r.date.replace(/-/g, '')}T${minToStr(min).replace(':', '')}00`;
  const box = r.box?.name ?? 'Box';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Turno ${box} · Punto Almagro`,
    dates: `${stamp(r.start)}/${stamp(r.end)}`,
    ctz: 'America/Argentina/Buenos_Aires',
    details: `Reserva de ${box}. Recordá dejar el box limpio y ordenado al terminar.`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
