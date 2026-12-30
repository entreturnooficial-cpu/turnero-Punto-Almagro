import { shortRange } from '../../../shared/utils/format.js';

/**
 * Las máquinas de un turno son de dos tipos: las que se sumaron al reservar van por todo el turno, y las que se
 * alquilaron por horas dicen a qué hora (start y end) y lo que se pagó por ellas (amount).
 */
export const isRented = (m) => Number.isFinite(m.start);

/** Lo que sale alquilar una máquina esas horas (la misma cuenta que el servidor). */
export const rentalPrice = ({ start, end }, pricePerHour) => Math.round(((end - start) / 60) * pricePerHour);

/** Lo que se pagó en un turno por máquinas alquiladas por horas. */
export const rentedTotal = (r) =>
  (r.machines ?? []).filter(isRented).reduce((sum, m) => sum + (m.amount ?? 0), 0);

/** "Radiofrecuencia" (todo el turno) o "Radiofrecuencia de 10 a 12 h". */
export const machineLabel = (m) => (isRented(m) ? `${m.name} de ${shortRange(m.start, m.end)}` : m.name);
