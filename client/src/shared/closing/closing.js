/*
 * El cartel de los días que cierra la administradora. notice (useBranding) es null si no va ninguno, o:
 * { text: lo que escribió, from y to: los días, back: cuándo vuelve a atender (null si no se sabe), bookable: si para ese
 * día ya se puede reservar }.
 */
import { DAYS, daysBetween, today, weekday } from '../utils/format.js';

/** «lunes 4/1», para el medio de una frase. */
export const onDay = (iso) =>
  `${DAYS[weekday(iso)].toLowerCase()} ${Number(iso.slice(8))}/${Number(iso.slice(5, 7))}`;

/** ¿Va ese día? Se fija también acá: lo último que se vio queda guardado en el navegador, y puede ser de otra semana. */
export const isOn = (notice, now = today()) =>
  Boolean(notice) && (now <= notice.to || Boolean(notice.back && now < notice.back));

/**
 * Lo que dice abajo, en frases: qué días cierra, si todavía no empezaron, y cuándo vuelve. inviting: a quien puede reservar se
 * le dice, mientras está cerrado, si ya puede para cuando vuelvan.
 */
export function phrasesOf({ from, to, back, bookable }, { inviting = false, now = today() } = {}) {
  const started = now >= from;
  return [
    !started && (from === to ? `El ${onDay(from)}.` : `Del ${onDay(from)} al ${onDay(to)}.`),
    back && (daysBetween(now, back) === 1 ? 'Volvemos mañana.' : `Volvemos el ${onDay(back)}.`),
    started && !back && `Hasta el ${onDay(to)}.`,
    started && bookable && inviting && 'Ya podés reservar desde esa fecha.',
  ].filter(Boolean);
}
