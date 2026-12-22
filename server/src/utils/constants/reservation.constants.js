/*
 * Estados de una reserva:
 *  - pendiente_pago: está esperando el pago por Mercado Pago; retiene el turno hasta holdUntil.
 *  - confirmada: pago acreditado (o reserva cargada por la administradora). "Cumplida" no se guarda:
 *    es una confirmada cuya fecha ya pasó.
 *  - cancelada: la canceló el inquilino o la administración.
 *  - vencida: no se pagó dentro del plazo y el sistema liberó el turno (RN10).
 * El único medio de pago de las profesionales es Mercado Pago. "efectivo" queda solo para lo que la
 * administradora registra a mano (una reserva que carga ella o un saldo que le pagaron en persona).
 */
export const RESERVATION_STATUS = ['pendiente_pago', 'confirmada', 'cancelada', 'vencida'];
export const PAY_TYPES = ['sena', 'total'];
export const METHODS = ['mp', 'efectivo'];
export const CANCELLABLE_STATUS = ['pendiente_pago', 'confirmada'];

/** Minutos que se retiene un turno mientras se paga (RN10). */
export const HOLD_MINUTES = 15;
/** Máximo de turnos retenidos sin pagar por persona: evita que alguien bloquee la agenda. */
export const MAX_UNPAID_HOLDS = 8;
/** Fechas que se pueden reservar juntas, en un solo pago (semanas y días sumados). */
export const MAX_WEEKS = 8;
/** Días que se pueden pedir de agenda de una vez. */
export const MAX_AGENDA_DAYS = 42;
