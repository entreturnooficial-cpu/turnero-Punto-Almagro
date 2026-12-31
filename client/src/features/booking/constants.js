/**
 * Un turno fijo se reserva por 4 semanas. Turnos que se reservan juntos, en un solo pago (el mismo tope que pone el
 * servidor): hasta todos los días de la semana durante esas semanas.
 */
export const FIXED_WEEKS = 4;
export const MAX_DATES = 7 * FIXED_WEEKS;
