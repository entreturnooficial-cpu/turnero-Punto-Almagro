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
 *
 * Quitar una máquina alquilada por horas sin cancelar el turno (machineRefundFor): con cancelDays o más se
 * devuelve entera; con menos ya no se puede, salvo que la quite la administración.
 */
import { rentedTotal } from './machine.util.js';
import { awaitsAnswer } from './reservation.util.js';
import { daysUntil } from './time.util.js';

/** Lo abonado por la reserva (lo acreditado). */
export function amountPaid(r) {
  return r.paid ?? 0;
}

const depositOf = (settings, r) =>
  r.deposit ?? Math.round((((r.total ?? 0) - rentedTotal(r)) * settings.depositPct) / 100);

/** ¿Avisa con la anticipación de la política? since aclara desde qué fecha se cuenta, si cambió el turno de día. */
function noticeOf(settings, r, now) {
  const from = r.policyFrom?.date ? r.policyFrom : r;
  const moved = from.date !== r.date || from.start !== r.start;
  return {
    early: daysUntil(from.date, from.start, now) >= settings.cancelDays,
    since: moved ? ' (se cuenta desde la fecha que tenía el turno antes de cambiarlo)' : '',
  };
}

/** Lo que se devuelve al quitar de un turno una máquina alquilada por horas, y si todavía se puede (allowed). */
export function machineRefundFor(settings, r, machine, now, { byAdmin = false } = {}) {
  const all = { allowed: true, amount: machine.amount };
  if (byAdmin)
    return { ...all, rule: 'Lo quita la administración: se devuelve todo lo que se pagó por el equipo.' };
  const { early, since } = noticeOf(settings, r, now);
  if (early || awaitsAnswer(r)) return { ...all, rule: 'Se devuelve todo lo que pagaste por el equipo.' };
  return {
    allowed: false,
    amount: 0,
    rule: `Faltan menos de ${settings.cancelDays} días para el turno${since}: el equipo ya no se puede quitar. Si tenés un problema, hablalo con la administración.`,
  };
}

/** ¿Dejó seña? La que carga la administradora sin cobrar nada también se guarda como «sena», pero esa no la dejó. */
export const leftDeposit = (r) =>
  r.payType === 'sena' && (!r.byAdmin || r.payments.some((p) => p.kind === 'sena'));

export function refundFor(settings, r, now, { byAdmin = false } = {}) {
  const paid = amountPaid(r);
  const s = settings;
  if (byAdmin)
    return {
      amount: paid,
      rule: paid
        ? 'Cancelado por la administración: se devuelve todo lo abonado.'
        : 'Cancelado por la administración: todavía no se había abonado nada.',
    };
  if (paid === 0) return { amount: 0, rule: 'Todavía no habías abonado nada: no corresponde devolución.' };
  if (awaitsAnswer(r))
    return {
      amount: paid,
      rule: 'La administración cambió el consultorio de este turno: se devuelve todo lo abonado.',
    };
  const { early, since } = noticeOf(s, r, now);

  // «La seña no se devuelve», salvo que ya no se use: a quien pagó el total no se le puede retener una seña que no hay.
  if (s.depositNonRefundable && (s.depositFrom !== null || leftDeposit(r))) {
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
  // Sin seña, también la que cargó la administradora sin cobrar y después se pagó entera.
  if (r.payType === 'total' || (s.depositFrom === null && !leftDeposit(r))) {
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

/** Las reglas en pocas líneas. sena: si se usa la seña (o esa reserva la dejó antes de que se dejara de usar). */
export function policyLines(s, { sena = s.depositFrom !== null } = {}) {
  if (!sena) {
    return [
      `Con ${s.cancelDays} días o más de anticipación: se devuelve todo lo abonado.`,
      `Con menos de ${s.cancelDays} días: se devuelve el ${s.lateRefundPct}%.`,
    ];
  }
  if (s.depositNonRefundable) {
    return [
      `La seña (el ${s.depositPct}% de cada turno) no se devuelve en ningún caso, aunque pagues el total.`,
      `Con ${s.cancelDays} días o más de anticipación: se devuelve todo lo demás que hayas pagado.`,
      `Con menos de ${s.cancelDays} días: de lo que pagaste además de la seña, se devuelve el ${s.lateRefundPct}%.`,
    ];
  }
  return [
    `Con ${s.cancelDays} días o más de anticipación: se devuelve todo lo abonado (seña o total).`,
    `Con menos de ${s.cancelDays} días: si dejaste seña, no se devuelve; si pagaste el total, se devuelve el ${s.lateRefundPct}%.`,
  ];
}
