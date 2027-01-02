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
/** Lo que respondió la profesional cuando la pasaron de box por un imprevisto. */
export const BOX_CHANGE_STATUS = ['pendiente', 'confirmado', 'cambiado', 'cancelado'];
export const CANCELLABLE_STATUS = ['pendiente_pago', 'confirmada'];

/** Minutos que se retiene un turno mientras se paga (RN10). */
export const HOLD_MINUTES = 15;
/**
 * Un turno fijo se reserva por 4 semanas. Turnos que se pueden reservar juntos, en un solo pago: hasta todos los
 * días de la semana durante esas semanas (los sumados con "Agregar días" se repiten igual).
 */
export const FIXED_WEEKS = 4;
export const MAX_DATES = 7 * FIXED_WEEKS;
/**
 * Máximo de turnos retenidos sin pagar por persona: evita que alguien bloquee la agenda. Alcanza
 * para una reserva de MAX_DATES turnos, pero no para sumarle otras sin pagar.
 */
export const MAX_UNPAID_HOLDS = MAX_DATES;
/**
 * Reservas (de uno o varios turnos juntos) que se pueden dejar sin pagar antes de tener que esperar: al llegar
 * a ese número en las últimas ABANDONED_WINDOW_HOURS, no se puede reservar hasta que pase ese tiempo. Así nadie
 * ocupa los boxes gratis volviendo a retenerlos cada vez que vence el plazo. Soltar una reserva enseguida
 * (HOLD_GRACE_MINUTES) no cuenta: es corregir un error.
 */
export const MAX_ABANDONED_HOLDS = 2;
export const ABANDONED_WINDOW_HOURS = 3;
export const HOLD_GRACE_MINUTES = 5;
/** Hasta cuántos días para atrás puede la administradora cargar un turno que ya pasó. */
export const LATE_DAYS = 365;
/** Días que se pueden pedir de agenda de una vez. */
export const MAX_AGENDA_DAYS = 42;
