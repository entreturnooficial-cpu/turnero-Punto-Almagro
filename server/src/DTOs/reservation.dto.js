import { awaitsAnswer } from '../utils/reservation.util.js';
import { isPast } from '../utils/time.util.js';

/** Una reserva como la ve el front: sus datos más el saldo, si ya se cumplió y si está por venir. */
export class ReservationDto {
  constructor(reservation, now) {
    Object.assign(this, reservation.toJSON());
    this.balance = Math.max(0, reservation.total - reservation.paid);
    this.fulfilled = reservation.status === 'confirmada' && isPast(reservation.date, reservation.end, now); // "Cumplida"
    this.upcoming = !isPast(reservation.date, reservation.start, now);
    // La pasaron de box por un imprevisto y todavía puede responder si le sirve.
    this.needsAnswer = this.upcoming && awaitsAnswer(reservation);
  }
}
