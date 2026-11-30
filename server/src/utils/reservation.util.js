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
