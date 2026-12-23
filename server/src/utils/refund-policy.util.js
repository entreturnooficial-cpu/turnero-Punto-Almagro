/*
 * Política de cancelación (refundFor y policyLines de demo/js/store.js), sin base de datos.
 *
 *                     | cancela con cancelDays o más | con menos
 *   dejó seña         | se devuelve la seña          | no se devuelve
 *   pagó el total     | se devuelve el 100 %         | se devuelve lateRefundPct
 *
 * Con depositNonRefundable ("la seña no se devuelve"), si cancela la profesional, la seña nunca
 * vuelve: los porcentajes corren sobre lo que pagó de más que la seña.
 * Si cancela la administración, se devuelve todo lo abonado (es la forma de hacer una excepción).
 * También si la administración le cambió el box por un imprevisto y ella prefiere cancelar.
 * Si la profesional cambió el turno de día, los días se cuentan desde la fecha más temprana que tuvo.
 */
import { awaitsAnswer } from './reservation.util.js';
import { daysUntil } from './time.util.js';

/** Lo abonado por la reserva (lo acreditado). */
export function amountPaid(r) {
  return r.paid ?? 0;
}

const depositOf = (settings, r) => r.deposit ?? Math.round(((r.total ?? 0) * settings.depositPct) / 100);

export function refundFor(settings, r, now, { byAdmin = false } = {}) {
  const paid = amountPaid(r);
  const s = settings;
  if (byAdmin) return { amount: paid, rule: 'Cancelado por la administración: se devuelve todo lo abonado.' };
  if (paid === 0) return { amount: 0, rule: 'Todavía no habías abonado nada: no corresponde devolución.' };
  if (awaitsAnswer(r))
    return {
      amount: paid,
      rule: 'La administración cambió el box de este turno: se devuelve todo lo abonado.',
    };
  const from = r.policyFrom?.date ? r.policyFrom : r;
  const moved =
    Boolean(r.policyFrom?.date) && (r.policyFrom.date !== r.date || r.policyFrom.start !== r.start);
  const since = moved ? ' (se cuenta desde la fecha que tenía el turno antes de cambiarlo)' : '';
  const days = daysUntil(from.date, from.start, now);
  const early = days >= s.cancelDays;

  if (s.depositNonRefundable) {
    const extra = Math.max(0, paid - depositOf(s, r));
    if (early) {
      return {
        amount: extra,
        rule: `Cancelás con ${s.cancelDays} días o más de anticipación${since}: se devuelve lo abonado menos la seña, que no se devuelve.`,
      };
    }
    return {
      amount: Math.round((extra * s.lateRefundPct) / 100),
      rule: `Cancelás con menos de ${s.cancelDays} días de anticipación${since}: la seña no se devuelve y de lo demás se devuelve el ${s.lateRefundPct}%.`,
    };
  }

  if (early) {
    return {
      amount: paid,
      rule: `Cancelás con ${s.cancelDays} días o más de anticipación${since}: se devuelve todo lo abonado.`,
    };
  }
  if (r.payType === 'total') {
    return {
      // Sobre lo que pagó: si al pasarlo a un box más caro quedó una diferencia sin pagar, esa no cuenta.
      amount: Math.round((Math.min(paid, r.total) * s.lateRefundPct) / 100),
      rule: `Cancelás con menos de ${s.cancelDays} días de anticipación${since} y pagaste el total: se devuelve el ${s.lateRefundPct}%.`,
    };
  }
  return {
    amount: Math.max(0, paid - depositOf(s, r)),
    rule: `Cancelás con menos de ${s.cancelDays} días de anticipación${since}: la seña no se devuelve.`,
  };
}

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
