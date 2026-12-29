/*
 * Cuentas y textos que salen de los ajustes (los mismos de la API, para mostrarlos antes de reservar).
 * El precio que se cobra lo calcula siempre el servidor.
 */
import { money } from '../../../shared/utils/format.js';

/**
 * Precio por hora de un box: el propio, si la administradora le puso uno; si no, `fallback` (el de
 * la categoría de quien reserva, o el general). Es la misma regla que usa el servidor.
 */
export const priceForBox = (box, fallback) =>
  Number.isFinite(box?.pricePerHour) ? box.pricePerHour : fallback;

/**
 * El precio de los boxes para quien mira (`base` = el de su categoría o el general), por `hours`
 * horas: "$15.000" si todos salen lo mismo, "$15.000 a $25.000" si no.
 */
export function priceRangeText(boxes, base, hours = 1) {
  const prices = (boxes?.length ? boxes : [null]).map((b) => priceForBox(b, base) * hours);
  const [min, max] = [Math.min(...prices), Math.max(...prices)];
  return min === max ? money(min) : `${money(min)} a ${money(max)}`;
}

/** Lo que sale una máquina por esas horas. */
export const machinePrice = ({ start, end }, pricePerHour) => Math.round(((end - start) / 60) * pricePerHour);

/**
 * Precio de un turno: horas × precio por hora (el del box o el de la categoría de quien reserva; si
 * no se pasa, el general) más las máquinas, cada una por sus horas (las del turno, si no se alquiló por
 * menos). La seña es el porcentaje del total.
 */
export function quote(settings, start, end, { pricePerHour = settings.pricePerHour, machines = [] } = {}) {
  const hours = (end - start) / 60;
  const total = machines.reduce(
    (sum, m) => sum + machinePrice(m.amount ? m : { start, end }, m.pricePerHour),
    Math.round(hours * pricePerHour),
  );
  return { hours, total, deposit: Math.round((total * settings.depositPct) / 100) };
}

/** Política de cancelación en dos líneas. */
export function policyLines(s) {
  if (s.depositNonRefundable) {
    return [
      'La seña no se devuelve en ningún caso.',
      `Con ${s.cancelDays} días o más de anticipación: se devuelve todo lo demás que hayas pagado.`,
      `Con menos de ${s.cancelDays} días: de lo que pagaste además de la seña, se devuelve el ${s.lateRefundPct}%.`,
    ];
  }
  return [
    `Con ${s.cancelDays} días o más de anticipación: se devuelve todo lo abonado (seña o total).`,
    `Con menos de ${s.cancelDays} días: si dejaste seña, no se devuelve; si pagaste el total, se devuelve el ${s.lateRefundPct}%.`,
  ];
}

/** Términos y condiciones, un punto por línea. */
export const termsList = (s) =>
  (s.terms ?? '')
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean);
