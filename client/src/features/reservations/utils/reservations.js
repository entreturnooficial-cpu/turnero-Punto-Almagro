import { fmtDate, isPast, minToStr, range } from '../../../shared/utils/format.js';
import { siteName } from '../../../shared/site/useSite.js';

/** Una reserva que todavía ocupa el turno (la que espera el pago, solo mientras dura la retención). */
export function isActive(r, now = Date.now()) {
  if (r.status === 'confirmada') return true;
  return r.status === 'pendiente_pago' && new Date(r.holdUntil).getTime() > now;
}

/** Estado para la etiqueta: suma "cumplida" y "venció el plazo de pago". */
export function statusKey(r, now = Date.now()) {
  if (r.fulfilled) return 'cumplida';
  if (r.status === 'pendiente_pago' && !isActive(r, now)) return 'vencida';
  return r.status;
}

/** Próximas (activas y por venir) e historial (el resto, lo más nuevo primero). */
export function splitReservations(list, now = Date.now()) {
  const upcoming = list
    .filter((r) => isActive(r, now) && !isPast(r.date, r.start))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const rest = list
    .filter((r) => !upcoming.includes(r))
    .sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start);
  return { upcoming, rest };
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

/** Link para agregar el turno al Google Calendar de la inquilina. */
export function gcalUrl(r) {
  const stamp = (min) => `${r.date.replace(/-/g, '')}T${minToStr(min).replace(':', '')}00`;
  const box = r.box?.name ?? 'Box';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Turno ${box} · ${siteName()}`,
    dates: `${stamp(r.start)}/${stamp(r.end)}`,
    ctz: 'America/Argentina/Buenos_Aires',
    details: `Reserva de ${box}. Recordá dejar el box limpio y ordenado al terminar.`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
