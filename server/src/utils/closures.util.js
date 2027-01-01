/*
 * Los días seguidos que cierra la administradora (vacaciones, un puente, un arreglo), con el cartel que leen las
 * profesionales. Qué fechas quedan cerradas lo dice utils/holidays.util.js.
 */
import { addDays, startOfWeek } from './time.util.js';
import { isOpenDay } from './holidays.util.js';

const FAR = 120; // hasta cuántos días después se busca cuándo vuelve a atender

/** El primer día que se atiende después de esa fecha, o null si no hay ninguno cerca. */
function nextOpenDay(settings, date) {
  for (let i = 1; i <= FAR; i++) if (isOpenDay(settings, addDays(date, i))) return addDays(date, i);
  return null;
}

/**
 * El cartel que va ese día, o null. Aparece desde que esas fechas se pueden reservar y se va el día que vuelve a atender
 * (back; null si no se sabe). bookable: si para ese día ya se puede reservar. Si hay más de uno, va el de los días que están
 * cerrados ahora; si no, el último que terminó, si todavía no abrió (un domingo, por ejemplo), y si no, el próximo. Si hoy
 * está cerrado sin cartel y de ahí sigue de largo con ese, cuentan como un solo cierre: from es el primer día.
 */
export function noticeOn(settings, today) {
  const last = addDays(startOfWeek(today), (settings.bookingWeeksAhead ?? 8) * 7 + 6);
  const signs = (settings.closures ?? [])
    .filter((x) => x.message && x.from <= last)
    .map(({ message, from, to }) => ({ text: message, from, to, back: nextOpenDay(settings, to) }))
    .filter(({ to, back }) => today <= to || (back && today < back))
    .sort((a, b) => a.from.localeCompare(b.from));
  const over = signs.filter((x) => x.to < today).sort((a, b) => b.to.localeCompare(a.to));
  const sign = signs.find((x) => x.from <= today && today <= x.to) ?? over[0] ?? signs[0];
  if (!sign) return null;
  const start = settings.closures.find((x) => x.from <= today && today <= x.to)?.from;
  const isOne = start < sign.from && nextOpenDay(settings, today) === sign.back;
  return {
    ...sign,
    ...(isOne && { from: start }),
    bookable: Boolean(sign.back && sign.back <= last),
  };
}
