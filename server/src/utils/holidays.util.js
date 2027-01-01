/*
 * Feriados nacionales de la Argentina, calculados con la Ley 27.399 (así sirven para cualquier año, sin
 * cargar un calendario). No están los que define el Gobierno cada año: los puentes turísticos y el traslado
 * de un feriado que cae sábado o domingo (Decreto 614/2025). Esos los agrega la administradora en Ajustes.
 */
import { addDays, weekday } from './time.util.js';

const FIXED = [
  ['01-01', 'Año Nuevo'],
  ['03-24', 'Día de la Memoria'],
  ['04-02', 'Día del Veterano y de los Caídos en Malvinas'],
  ['05-01', 'Día del Trabajador'],
  ['05-25', 'Revolución de Mayo'],
  ['06-20', 'Día de la Bandera'],
  ['07-09', 'Día de la Independencia'],
  ['12-08', 'Inmaculada Concepción'],
  ['12-25', 'Navidad'],
];

/** Se corren al lunes: si caen martes o miércoles, al anterior; si caen jueves o viernes, al siguiente. */
const MOVABLE = [
  ['06-17', 'Paso a la Inmortalidad de Güemes'],
  ['08-17', 'Paso a la Inmortalidad de San Martín'],
  ['10-12', 'Día del Respeto a la Diversidad Cultural'],
  ['11-20', 'Día de la Soberanía Nacional'],
];
const SHIFT = { 2: -1, 3: -2, 4: 4, 5: 3 };

/** Domingo de Pascua (calendario gregoriano): de ahí salen Carnaval y Viernes Santo. */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

const years = new Map();
function ofYear(year) {
  if (years.has(year)) return years.get(year);
  const map = new Map();
  // Dos feriados pueden caer el mismo día (Viernes Santo y Malvinas, por ejemplo): van los dos nombres.
  const add = (date, name) => map.set(date, map.has(date) ? `${map.get(date)} y ${name}` : name);
  for (const [day, name] of FIXED) add(`${year}-${day}`, name);
  const sunday = easter(year);
  add(addDays(sunday, -48), 'Carnaval');
  add(addDays(sunday, -47), 'Carnaval');
  add(addDays(sunday, -2), 'Viernes Santo');
  for (const [day, name] of MOVABLE) {
    const date = `${year}-${day}`;
    add(addDays(date, SHIFT[weekday(date)] ?? 0), name);
  }
  years.set(year, map);
  return map;
}

/** El nombre del feriado de esa fecha, o null si no es feriado. */
export const holidayName = (date) => ofYear(Number(date.slice(0, 4))).get(date) ?? null;

/** Los feriados entre dos fechas (inclusive), en orden: [{ date, name }]. */
export function holidaysBetween(from, to) {
  const out = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
    for (const [date, name] of ofYear(y)) if (date >= from && date <= to) out.push({ date, name });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Los días seguidos que cerró la administradora y que tienen esa fecha. Si hay más de uno, el que lleva cartel. */
function closureOn({ closures = [] }, date) {
  const here = closures.filter((x) => x.from <= date && date <= x.to);
  return here.find((x) => x.message) ?? here[0];
}

/**
 * Por qué está cerrado un día que por la semana estaría abierto: 'Feriado: Navidad', el cartel que puso la administradora
 * si lo cerró ella, o 'Cerrado' si no puso ninguno. null si ese día se atiende (también un feriado que ella decidió abrir).
 */
export function closedReason(settings, date) {
  const closure = closureOn(settings, date);
  if (closure) return closure.message || 'Cerrado';
  if (settings.closedDates?.includes(date)) return 'Cerrado';
  const name = holidayName(date);
  return name && !settings.openHolidays?.includes(date) ? `Feriado: ${name}` : null;
}

/** ¿Se atiende ese día? (día de la semana elegido en Ajustes y que no sea feriado ni esté cerrado) */
export const isOpenDay = (settings, date) =>
  settings.openDays.includes(weekday(date)) && !closedReason(settings, date);
