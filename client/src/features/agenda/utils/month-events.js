import { firstName } from '../../../shared/utils/format.js';

/*
 * Qué se anota en cada día del mes, según quién mira. Reciben un bloque de la agenda y devuelven { text, tone, brief } o
 * null si ese bloque no se anota. brief: en el cuadro del día alcanza con la hora (lo demás lo dicen los lectores).
 */
const reservationTone = (item, tone) => (item.reservation?.status === 'pendiente_pago' ? 'pending' : tone);

/** La profesional ve solo sus turnos, y de un box por vez. */
export const tenantEvent = (item) =>
  item.kind === 'reserva' && item.mine
    ? { text: 'Tu turno', brief: true, tone: reservationTone(item, 'mine') }
    : null;

/** La administradora ve quién reservó y lo que usa ella. */
export function adminEvent(item) {
  if (item.kind === 'bloqueo') return { text: 'Vos', tone: 'block' };
  if (item.kind !== 'reserva') return null;
  return {
    text: firstName(item.reservation.tenant?.name) || 'Reserva',
    tone: reservationTone(item, 'res'),
  };
}
