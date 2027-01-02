/*
 * Fechas, horas y plata (portado de demo/js/utils.js).
 * Una fecha es 'AAAA-MM-DD' y una hora son minutos desde las 00:00, igual que en la API.
 * Las cuentas de días se hacen en UTC sobre la fecha pura; "hoy" se toma en hora de Argentina.
 */
export const TIME_ZONE = 'America/Argentina/Buenos_Aires';

export const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const DAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const MONTHS = [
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

const pad = (n) => String(n).padStart(2, '0');
const toUtc = (iso) => new Date(`${iso}T00:00:00Z`);
const fromUtc = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Fecha y minuto actuales en Argentina. */
export function localNow(instant = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

export const today = () => localNow().date;

export function addDays(iso, n) {
  const d = toUtc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

export const weekday = (iso) => toUtc(iso).getUTCDay();
/** Lunes de la semana de esa fecha. */
export const startOfWeek = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000);

export const minToStr = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export function strToMin(s) {
  const [h, m] = String(s).split(':').map(Number);
  return h * 60 + (m || 0);
}
/** "08:00 a 12:00" */
export const range = (start, end) => `${minToStr(start)} a ${minToStr(end)}`;
const shortTime = (m) => (m % 60 ? `${Math.floor(m / 60)}:${pad(m % 60)}` : String(m / 60));
/** "8 a 12 h" */
export const shortRange = (start, end) => `${shortTime(start)} a ${shortTime(end)} h`;

/** "2 horas", "1 h 30 min" */
export function hoursLabel(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!m) return h === 1 ? '1 hora' : `${h} horas`;
  return h ? `${h} h ${m} min` : `${m} min`;
}

/** "Hoy", "Mañana", "Ayer" o null. */
export function relDays(iso, base = today()) {
  const d = daysBetween(base, iso);
  return d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : d === -1 ? 'Ayer' : null;
}

const RECENT = 180; // en días: uno de diciembre visto en enero se entiende sin el año
/** Si a un día que ya pasó hay que ponerle el año: es de otro, y de hace rato. Sin eso «13/1» parece el de la semana que viene. */
export const needsYear = (iso, base = today()) =>
  iso.slice(0, 4) !== base.slice(0, 4) && daysBetween(iso, base) > RECENT;

export const isPast = (iso, min, now = localNow()) => iso < now.date || (iso === now.date && min < now.min);

/** "$40.000" */
export const money = (n) => '$' + Math.round(n).toLocaleString('es-AR');

/** "Martes 25 de noviembre" */
export function fmtDate(iso) {
  const d = toUtc(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`;
}
/** "Mar 25/11" */
export function fmtDateShort(iso) {
  const d = toUtc(iso);
  return `${DAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}
/** "23 al 29 de noviembre" */
export function fmtWeek(startIso) {
  const a = toUtc(startIso);
  const b = toUtc(addDays(startIso, 6));
  if (a.getUTCMonth() === b.getUTCMonth())
    return `${a.getUTCDate()} al ${b.getUTCDate()} de ${MONTHS[b.getUTCMonth()]}`;
  return `${a.getUTCDate()} de ${MONTHS[a.getUTCMonth()]} al ${b.getUTCDate()} de ${MONTHS[b.getUTCMonth()]}`;
}
/** Fecha y hora de un instante: "25/11 14:05" (en hora de Argentina). */
export function fmtStamp(instant) {
  const d = new Date(instant);
  const parts = new Intl.DateTimeFormat('es-AR', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('day')}/${get('month')} ${get('hour')}:${get('minute')}`;
}
export const monthName = (i) => MONTHS[i];

const TITLE = /^(?:dra?|lic(?:da|do)?|profa?|mg(?:ter)?|od|psic|kl?g[ao]|nut|t[eé]c|sra?|srta)\.?\s+(?=\S)/i;
/** «Laura» de «Lic. Laura Gómez»: para saludar y para la agenda, sin el título. */
export function firstName(name) {
  const rest = String(name ?? '').trim();
  return TITLE.test(rest) ? firstName(rest.replace(TITLE, '')) : rest.split(/\s+/)[0];
}

/** «1 día», «7 días» */
export const daysText = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
/** El botón de una lista que se muestra de a poco: «Ver más · quedan 47». */
export const moreText = (left) => `Ver más · ${left === 1 ? 'queda 1' : `quedan ${left}`}`;

/** El día 1 del mes que está n meses después (o antes, si es negativo) del de esa fecha. */
export function addMonths(iso, n) {
  const d = toUtc(`${iso.slice(0, 7)}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return fromUtc(d);
}
/** Los días que se ven al mirar un mes: semanas enteras, del lunes de la primera al domingo de la última. */
export function monthRange(iso) {
  const last = addDays(addMonths(iso, 1), -1);
  return { from: startOfWeek(addMonths(iso, 0)), to: addDays(startOfWeek(last), 6) };
}
/** "Enero de 2027" */
export function fmtMonth(iso) {
  const name = MONTHS[Number(iso.slice(5, 7)) - 1];
  return `${name[0].toUpperCase()}${name.slice(1)} de ${iso.slice(0, 4)}`;
}
/** Hora de un instante en Argentina: "14:05". */
export function fmtTime(instant) {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(instant));
}
