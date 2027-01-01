/*
 * Cuentas y textos que salen de los ajustes (los mismos de la API, para mostrarlos antes de reservar).
 * El precio que se cobra lo calcula siempre el servidor.
 */
import { daysText, money } from '../../../shared/utils/format.js';
import { isRented, rentedTotal } from './machines.js';

/**
 * Precio por hora de quien reserva en un box: el que arregló con la administradora (`agreed`), que vale en
 * cualquier box, o el del box. `fallback`: el general de los ajustes, para un box que todavía no tenga el suyo.
 * Es la misma regla que usa el servidor.
 */
export const priceForBox = (box, fallback, agreed = null) =>
  [agreed, box?.pricePerHour].find(Number.isFinite) ?? fallback;

/**
 * El precio de los boxes para quien mira (`base` = el general), por `hours`
 * horas: "$15.000" si todos salen lo mismo, "$15.000 a $25.000" si no.
 */
export function priceRangeText(boxes, base, { hours = 1, agreed } = {}) {
  const prices = (boxes?.length ? boxes : [null]).map((b) => priceForBox(b, base, agreed) * hours);
  const [min, max] = [Math.min(...prices), Math.max(...prices)];
  return min === max ? money(min) : `${money(min)} a ${money(max)}`;
}

/**
 * Precio de un turno: horas × precio por hora (el del box) más las máquinas: las que van todo el turno, por las mismas horas; las alquiladas
 * por horas, lo que se pagó por ellas. La seña es el porcentaje del total.
 */
export function quote(settings, start, end, { pricePerHour = settings.pricePerHour, machines = [] } = {}) {
  const hours = (end - start) / 60;
  const wholeTurn = machines.filter((m) => !isRented(m));
  const total =
    Math.round(hours * pricePerHour + wholeTurn.reduce((a, m) => a + hours * m.pricePerHour, 0)) +
    rentedTotal({ machines });
  return { hours, total, deposit: Math.round((total * settings.depositPct) / 100) };
}

/** Cuándo se puede dejar seña, en pocas palabras (nada, si es siempre). */
export function depositRule(s) {
  if (s.depositFrom === null) return 'Cada reserva se paga completa';
  return (s.depositFrom ?? 1) > 1 ? `Reservando ${s.depositFrom} turnos o más juntos` : '';
}

/** Política de cancelación en pocas líneas, con las mismas palabras que la API (refund-policy.util.js). */
export function policyLines(s) {
  const early = s.cancelDays
    ? `Con ${daysText(s.cancelDays)} o más de anticipación`
    : 'Hasta que empieza el turno';
  const late = `Con menos de ${daysText(s.cancelDays)}`;
  const part = s.lateRefundPct ? `se devuelve el ${s.lateRefundPct}%` : 'no se devuelve nada';
  const lines = [];
  if (s.depositFrom === null) lines.push(`${early}: se devuelve todo lo abonado.`, `${late}: ${part}.`);
  else if (s.depositNonRefundable)
    lines.push(
      `La seña (el ${s.depositPct}% de cada turno) no se devuelve en ningún caso, aunque pagues el total.`,
      `${early}: se devuelve todo lo demás que hayas pagado.`,
      `${late}: de lo que pagaste además de la seña, ${part}.`,
    );
  else
    lines.push(
      `${early}: se devuelve todo lo abonado (seña o total).`,
      `${late}: si dejaste seña, no se devuelve; si pagaste el total, ${part}.`,
    );
  // Con 0 días siempre se está a tiempo: el último renglón sobra.
  return s.cancelDays ? lines : lines.slice(0, -1);
}

/** Términos y condiciones, un punto por línea. */
export const termsList = (s) =>
  (s.terms ?? '')
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean);
