/** Reglas puras sobre una reserva (sin base de datos). */

/** ¿Ocupa el horario? Una pendiente de pago vencida ya no ocupa, aunque el cron todavía no la haya pasado. */
export function isActive(r, instant = new Date()) {
  if (r.status === 'confirmada') return true;
  if (r.status === 'pendiente_pago') return !r.holdUntil || new Date(r.holdUntil) > instant;
  return false;
}

/** Ingreso neto de una reserva: lo cobrado menos lo devuelto (netIncome de la demo). */
export function netIncome(r) {
  if (r.status === 'confirmada') return r.paid;
  if (r.status === 'cancelada') return r.paid - (r.cancel?.refund ?? 0);
  return 0;
}

/** Lo que salió el turno sin las máquinas alquiladas por horas, que se pagan aparte y enteras. */
export const turnTotal = (r) =>
  (r.total ?? 0) - (r.machines ?? []).reduce((sum, m) => sum + (m.amount ?? 0), 0);

/** ¿La pasaron de box por un imprevisto y todavía no dijo si le sirve? */
export const awaitsAnswer = (r) => r.status === 'confirmada' && r.boxChange?.status === 'pendiente';

/** El cambio de box ya respondido, para guardar (null si no había nada que responder). */
export function answered(r, status, at) {
  if (!awaitsAnswer(r)) return null;
  const { from, at: changedAt } = r.boxChange;
  return { status, from, at: changedAt, answeredAt: at };
}
