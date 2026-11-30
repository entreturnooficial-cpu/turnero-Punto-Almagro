/* Utilidades generales: fechas, horas, dinero y texto. */
window.App = window.App || {};

(function (App) {
  const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const DAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  const pad = (n) => String(n).padStart(2, '0');

  // Fechas como texto 'AAAA-MM-DD' en hora local.
  function toISO(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fromISO(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(iso, n) {
    const d = fromISO(iso);
    d.setDate(d.getDate() + n);
    return toISO(d);
  }
  function startOfWeek(iso) {
    const d = fromISO(iso);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // semana de lunes a domingo
    return toISO(d);
  }
  const today = () => toISO(new Date());

  // Horas como minutos desde las 00:00.
  const minToStr = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  function strToMin(s) {
    const [h, m] = String(s).split(':').map(Number);
    return h * 60 + (m || 0);
  }
  const range = (start, end) => minToStr(start) + ' a ' + minToStr(end);
  // Formato corto para la agenda: "8 a 12 h", "14:30 a 16 h".
  const shortTime = (m) => (m % 60 ? Math.floor(m / 60) + ':' + pad(m % 60) : String(m / 60));
  const shortRange = (start, end) => shortTime(start) + ' a ' + shortTime(end) + ' h';
  // "Hoy", "Mañana", "En 5 días"
  function relDays(iso) {
    const diff = Math.round((fromISO(iso) - fromISO(toISO(new Date()))) / 86400000);
    if (diff === 0) return 'Hoy';
    if (diff === 1) return 'Mañana';
    if (diff > 1) return 'En ' + diff + ' días';
    if (diff === -1) return 'Ayer';
    return 'Hace ' + -diff + ' días';
  }
  function hoursLabel(mins) {
    const h = mins / 60;
    return (Number.isInteger(h) ? h : h.toFixed(1).replace('.', ',')) + ' h';
  }

  function slotDate(iso, min) {
    const d = fromISO(iso);
    d.setMinutes(min);
    return d;
  }
  const isPast = (iso, min) => slotDate(iso, min).getTime() < Date.now();
  const daysUntil = (iso, min) => (slotDate(iso, min).getTime() - Date.now()) / 86400000;

  const money = (n) => '$' + Math.round(n).toLocaleString('es-AR');

  function fmtDate(iso) {
    const d = fromISO(iso);
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' de ' + MONTHS[d.getMonth()];
  }
  function fmtDateShort(iso) {
    const d = fromISO(iso);
    return DAYS_SHORT[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }
  function fmtWeek(startIso) {
    const a = fromISO(startIso);
    const b = fromISO(addDays(startIso, 6));
    if (a.getMonth() === b.getMonth()) {
      return a.getDate() + ' al ' + b.getDate() + ' de ' + MONTHS[b.getMonth()];
    }
    return a.getDate() + ' de ' + MONTHS[a.getMonth()] + ' al ' + b.getDate() + ' de ' + MONTHS[b.getMonth()];
  }
  function fmtStamp(isoStamp) {
    const d = new Date(isoStamp);
    return d.getDate() + '/' + (d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  const monthName = (i) => MONTHS[i];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const overlap = (a, b) => a.start < b.end && b.start < a.end;

  App.util = {
    DAYS, DAYS_SHORT, toISO, fromISO, addDays, startOfWeek, today, minToStr, strToMin,
    range, shortRange, relDays, hoursLabel, isPast, daysUntil, money, fmtDate, fmtDateShort, fmtWeek, fmtStamp,
    monthName, esc, uid, overlap,
  };
})(window.App);
