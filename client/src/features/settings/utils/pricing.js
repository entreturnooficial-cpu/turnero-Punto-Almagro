/*
 * Cuentas y textos que salen de los ajustes (los mismos de la API, para mostrarlos antes de reservar).
 * El precio que se cobra lo calcula siempre el servidor.
 */

/**
 * Precio de un turno: horas × precio por hora (el de la categoría de quien reserva; si no se pasa,
 * el general) más las máquinas, cada una por las mismas horas. La seña es el porcentaje del total.
 */
export function quote(settings, start, end, { pricePerHour = settings.pricePerHour, machines = [] } = {}) {
  const hours = (end - start) / 60;
  const total = Math.round(hours * pricePerHour + machines.reduce((a, m) => a + hours * m.pricePerHour, 0));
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
