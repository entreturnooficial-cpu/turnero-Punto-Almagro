/*
 * Fechas y horas del negocio, siempre en hora de Argentina.
 * Igual que la demo: una fecha es 'AAAA-MM-DD' y una hora son minutos desde las 00:00.
 * Las cuentas de días se hacen en UTC sobre la fecha pura, así el huso del servidor no influye.
 */
export const TIME_ZONE = 'America/Argentina/Buenos_Aires';

const pad = (n) => String(n).padStart(2, '0');
const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Fecha y minuto actuales en Argentina para un instante dado. */
export function localNow(instant = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

/** El instante en que empieza ese día en Argentina (no cambia la hora en el verano: siempre es -03:00). */
export const startOfDay = (iso) => new Date(`${iso}T00:00:00-03:00`);

const toUtc = (iso) => new Date(`${iso}T00:00:00Z`);
const fromUtc = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function isValidDate(iso) {
  return ISO_DATE.test(iso) && fromUtc(toUtc(iso)) === iso;
}

export function addDays(iso, n) {
  const d = toUtc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

/** 0 = domingo … 6 = sábado (como Date.getDay de la demo). */
export const weekday = (iso) => toUtc(iso).getUTCDay();

/** Lunes de la semana de esa fecha. */
export const startOfWeek = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));

export const daysBetween = (fromIso, toIso) => Math.round((toUtc(toIso) - toUtc(fromIso)) / 86400000);

/** ¿El momento (fecha, minuto) ya pasó respecto de now = localNow()? */
export function isPast(date, min, now) {
  return date < now.date || (date === now.date && min < now.min);
}

/** Días (con decimales) que faltan hasta (fecha, minuto). Negativo si ya pasó. */
export function daysUntil(date, min, now) {
  return daysBetween(now.date, date) + (min - now.min) / 1440;
}

export const minToStr = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const range = (start, end) => `${minToStr(start)} a ${minToStr(end)}`;
export const overlap = (a, b) => a.start < b.end && b.start < a.end;

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const DAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** "Martes 25 de noviembre" (como fmtDate de la demo). */
export function fmtDate(iso) {
  const d = toUtc(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`;
}

/** "Mar 25/11" (como fmtDateShort de la demo). */
export function fmtDateShort(iso) {
  const d = toUtc(iso);
  return `${DAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** "noviembre" (monthName de la demo; i = 0 para enero). */
export const monthName = (i) => MONTHS[i];
