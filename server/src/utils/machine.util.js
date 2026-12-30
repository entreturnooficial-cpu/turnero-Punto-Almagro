/*
 * Reglas de las máquinas, sin base de datos. Una máquina se usa siempre durante un turno, de dos maneras:
 *  - se suma al reservar: va por todo el turno y entra en su precio (no lleva horas propias);
 *  - se alquila por horas en un turno ya confirmado: lleva start, end y lo que se pagó por ella (amount).
 */
import { overlap } from './time.util.js';

/** ¿Se alquiló por horas? */
export const isRented = (m) => Number.isFinite(m.amount);

/** En qué horas del turno se usa: las que se alquilaron o, si se sumó al reservar, todas. */
export const machineHours = (turn, m) =>
  isRented(m) ? { start: m.start, end: m.end } : { start: turn.start, end: turn.end };

/** Lo que sale alquilarla esas horas. */
export const rentalPrice = ({ start, end }, pricePerHour) => Math.round(((end - start) / 60) * pricePerHour);

/** Lo que se pagó en un turno por máquinas alquiladas por horas. */
export const rentedTotal = (r) => (r.machines ?? []).filter(isRented).reduce((sum, m) => sum + m.amount, 0);

/** Lo mínimo que se alquila en un turno, en minutos (si el turno es más corto, todo el turno). */
export const minRental = (settings, turn) =>
  Math.min((settings.machineMinHours ?? 1) * 60, turn.end - turn.start);

/**
 * ¿Ese uso de la máquina impide usarla en `hours`, dentro del turno `turn`? Si no se puede pasar de un box a
 * otro en el medio de un turno (machinesMove en false), queda tomada todo el turno de quien la usa, salvo
 * para más horas de ese mismo turno (sameTurn).
 */
export const blocksMachine = (use, { turn, hours, sameTurn = false }, settings) =>
  settings.machinesMove === false && !sameTurn ? overlap(use.turn, turn) : overlap(use.hours, hours);
