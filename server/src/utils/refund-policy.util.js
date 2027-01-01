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
 * Si la profesional cambió el turno de día, los días se cuentan desde la fecha más temprana que tuvo. Si se lo adelantó
 * la administración sin que lo pidiera, desde la que tenía antes: ese cambio no le puede sacar la anticipación.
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

/** «1 día», «7 días» */
export const daysText = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;

/** «se devuelve el 50%»; con 0, «no se devuelve nada» */
const lateText = (s) => (s.lateRefundPct ? `se devuelve el ${s.lateRefundPct}%` : 'no se devuelve nada');

/** Desde qué momento ({ date, start }) se cuentan los días para la devolución de ese turno. */
export function countedFrom(r) {
  const { date, start } = [r.policyFrom, r.noticeFrom].find((x) => x?.date) ?? r;
  return { date, start };
}

/**
 * ¿Avisa con la anticipación de la política? when lo dice («Cancelás con 7 días o más de anticipación») y since aclara
 * desde qué fecha se cuenta, si el turno cambió de día. Con cancelDays en 0 se está a tiempo hasta que empieza.
 */
function noticeOf(settings, r, now) {
  const { cancelDays } = settings;
  const from = countedFrom(r);
  const moved = from.date !== r.date || from.start !== r.start;
  const early = daysUntil(from.date, from.start, now) >= cancelDays;
  const since = moved ? ' (se cuenta desde la fecha que tenía el turno antes de cambiarlo)' : '';
  const notice = early ? `con ${daysText(cancelDays)} o más` : `con menos de ${daysText(cancelDays)}`;
  const atStart = early ? 'antes de que empiece el turno' : 'con el turno ya empezado';
  return { early, since, when: `Cancelás ${cancelDays ? `${notice} de anticipación` : atStart}${since}` };
}

/** Lo que se devuelve al quitar de un turno una máquina alquilada por horas, y si todavía se puede (allowed). */
export function machineRefundFor(settings, r, machine, now, { byAdmin = false } = {}) {
  const all = { allowed: true, amount: machine.amount };
  if (byAdmin)
    return { ...all, rule: 'Lo quita la administración: se devuelve todo lo que se pagó por el equipo.' };
  const { early, since } = noticeOf(settings, r, now);
  if (early || awaitsAnswer(r)) return { ...all, rule: 'Se devuelve todo lo que pagaste por el equipo.' };
  const { cancelDays } = settings;
  const why = cancelDays
    ? `${cancelDays === 1 ? 'Falta' : 'Faltan'} menos de ${daysText(cancelDays)} para el turno`
    : 'El turno ya empezó';
  return {
    allowed: false,
    amount: 0,
    rule: `${why}${since}: el equipo ya no se puede quitar. Si tenés un problema, hablalo con la administración.`,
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
  const { early, when } = noticeOf(s, r, now);

  // «La seña no se devuelve», salvo que ya no se use: a quien pagó el total no se le puede retener una seña que no hay.
  if (s.depositNonRefundable && (s.depositFrom !== null || leftDeposit(r))) {
    const extra = Math.max(0, paid - depositOf(s, r));
    if (early) {
      return {
        amount: extra,
        rule: `${when}: se devuelve lo abonado menos la seña, que no se devuelve.`,
      };
    }
    return {
      amount: Math.round((extra * s.lateRefundPct) / 100),
      rule: `${when}: ${s.lateRefundPct ? `la seña no se devuelve y de lo demás ${lateText(s)}` : lateText(s)}.`,
    };
  }

  if (early) {
    return {
      amount: paid,
      rule: `${when}: se devuelve todo lo abonado.`,
    };
  }
  // Sin seña, también la que cargó la administradora sin cobrar y después se pagó entera.
  if (r.payType === 'total' || (s.depositFrom === null && !leftDeposit(r))) {
    return {
      // Sobre lo que pagó: si al pasarlo a un box más caro quedó una diferencia sin pagar, esa no cuenta.
      amount: Math.round((Math.min(paid, r.total) * s.lateRefundPct) / 100),
      rule: `${when}${s.lateRefundPct ? ' y pagaste el total' : ''}: ${lateText(s)}.`,
    };
  }
  return {
    amount: Math.max(0, paid - depositOf(s, r)),
    rule: `${when}: la seña no se devuelve.`,
  };
}

/**
 * Las reglas en pocas líneas. sena: si se usa la seña (o esa reserva la dejó antes de que se dejara de usar).
 * La página tiene su copia, con las mismas palabras: client/src/features/settings/utils/pricing.js.
 */
export function policyLines(s, { sena = s.depositFrom !== null } = {}) {
  const early = s.cancelDays
    ? `Con ${daysText(s.cancelDays)} o más de anticipación`
    : 'Hasta que empieza el turno';
  const late = `Con menos de ${daysText(s.cancelDays)}`;
  const lines = [];
  if (!sena) lines.push(`${early}: se devuelve todo lo abonado.`, `${late}: ${lateText(s)}.`);
  else if (s.depositNonRefundable)
    lines.push(
      `La seña (el ${s.depositPct}% de cada turno) no se devuelve en ningún caso, aunque pagues el total.`,
      `${early}: se devuelve todo lo demás que hayas pagado.`,
      `${late}: de lo que pagaste además de la seña, ${lateText(s)}.`,
    );
  else
    lines.push(
      `${early}: se devuelve todo lo abonado (seña o total).`,
      `${late}: si dejaste seña, no se devuelve; si pagaste el total, ${lateText(s)}.`,
    );
  // Con 0 días siempre se está a tiempo: el último renglón sobra.
  return s.cancelDays ? lines : lines.slice(0, -1);
}
