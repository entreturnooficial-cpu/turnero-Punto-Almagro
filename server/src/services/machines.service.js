import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { checkoutDao } from '../DAO/mongo/checkout-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { blocksMachine, isRented, machineHours, minRental, rentalPrice } from '../utils/machine.util.js';
import { machineRefundFor } from '../utils/refund-policy.util.js';
import { awaitsAnswer } from '../utils/reservation.util.js';
import { fmtDate, isPast } from '../utils/time.util.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';

/**
 * Las máquinas: cuándo está tomada cada una y el alquiler por horas dentro de un turno.
 * Mientras una profesional paga el alquiler, la máquina se la guarda ese mismo cobro (checkout.rental, hasta
 * holdUntil). Cuando se acredita, pasa a la reserva.
 */
export function createMachinesService({ settingsService, availabilityService, clock }) {
  /** Los usos de esas máquinas en un día: los de las reservas y los que se están pagando (held). */
  async function usesOn(machineIds, date, session = null) {
    const ids = machineIds.map(String);
    const [reservations, rentals] = [
      await reservationDao.findWithMachines(ids, date, clock(), session),
      await checkoutDao.findHeldRentals(ids, date, clock(), session),
    ];
    return [
      ...reservations.flatMap((r) =>
        r.machines
          .filter((m) => ids.includes(String(m.machine)))
          .map((m) => ({
            machine: String(m.machine),
            reservation: String(r._id),
            turn: { start: r.start, end: r.end },
            hours: machineHours(r, m),
          })),
      ),
      ...rentals.map(({ rental, reservations: [id] }) => ({
        machine: String(rental.machine),
        reservation: String(id),
        turn: { start: rental.turn.start, end: rental.turn.end },
        hours: { start: rental.start, end: rental.end },
        held: true,
      })),
    ];
  }

  /**
   * La primera de esas máquinas que está tomada cuando se la quiere usar, o undefined.
   *  - moving: la reserva que se está cambiando de día (lo suyo se mueve con ella);
   *  - within: el turno que le suma la máquina (lo que ella misma dejó a medio pagar no la frena).
   */
  async function findTaken(machines, turn, { settings, session = null, moving, within }) {
    const uses = (
      await usesOn(
        machines.map((m) => m.machine),
        turn.date,
        session,
      )
    ).filter((u) =>
      moving ? u.reservation !== String(moving) : !(u.held && u.reservation === String(within)),
    );
    return machines.find((m) =>
      uses.some(
        (u) =>
          u.machine === String(m.machine) &&
          blocksMachine(
            u,
            { turn, hours: machineHours(turn, m), sameTurn: u.reservation === String(within) },
            settings,
          ),
      ),
    );
  }

  /** Corta si alguna de esas máquinas está tomada en ese turno ({ date, start, end }). */
  async function assertFree(machines, turn, options) {
    if (!machines.length) return;
    const taken = await findTaken(machines, turn, options);
    if (taken)
      throw conflict(`El equipo «${taken.name}» ya está reservado el ${fmtDate(turn.date)} en ese horario.`);
  }

  /** Las máquinas activas y si están libres durante todo ese horario (para sumarlas al reservar). */
  async function availability({ date, start, end }) {
    const [list, settings] = await Promise.all([catalogDao.listMachines(), settingsService.get()]);
    const uses = await usesOn(
      list.map((m) => m._id),
      date,
    );
    const turn = { start, end };
    return list.map((m) => ({
      ...m.toJSON(),
      available: !uses.some(
        (u) => u.machine === String(m._id) && blocksMachine(u, { turn, hours: turn }, settings),
      ),
    }));
  }

  /* ---------- Alquiler por horas ---------- */

  function assertRentable(r) {
    if (r.status !== 'confirmada')
      throw badRequest('Para alquilar un equipo, el turno tiene que estar confirmado.');
    if (isPast(r.date, r.end, availabilityService.now())) throw badRequest('Ese turno ya pasó.');
  }

  async function activeMachine(id) {
    const machine = await catalogDao.findMachine(id);
    if (!machine?.active) throw badRequest('Ese equipo ya no está para alquilar.');
    return machine;
  }

  /**
   * Las horas de un turno para alquilar una máquina: las que están tomadas (sin decir por quién), las que ya
   * alquiló para ese turno, hasta qué hora ya pasó y desde cuántos minutos se alquila.
   */
  async function hoursFor(r, machineId) {
    assertRentable(r);
    const [machine, settings] = [await activeMachine(machineId), await settingsService.get()];
    const now = availabilityService.now();
    const turn = { start: r.start, end: r.end };
    const inTurn = ({ start, end }) => ({ start: Math.max(start, r.start), end: Math.min(end, r.end) });
    const uses = await usesOn([machine._id], r.date);
    const isOwn = (u) => u.reservation === String(r._id);
    return {
      machine: { id: String(machine._id), name: machine.name, pricePerHour: machine.pricePerHour },
      ...turn,
      busy: uses
        .filter((u) => !isOwn(u) && blocksMachine(u, { turn, hours: turn }, settings))
        .map((u) => (settings.machinesMove === false ? turn : inTurn(u.hours))),
      mine: uses.filter((u) => isOwn(u) && !u.held).map((u) => inTurn(u.hours)),
      ...(r.date === now.date && now.min > r.start && { passed: now.min }),
      minMinutes: minRental(settings, r),
      removable: machineRefundFor(settings, r, { amount: 0 }, now).allowed, // si la alquila, ¿después la puede quitar?
    };
  }

  /** Revisa el pedido y arma lo que se alquila, con el precio de hoy. */
  async function rentalFor(r, { machineId, start, end }, settings) {
    assertRentable(r);
    const machine = await activeMachine(machineId);
    if (start < r.start || end > r.end) throw badRequest('Elegí horas que estén dentro de tu turno.');
    if (isPast(r.date, start, availabilityService.now())) throw badRequest('Esa hora ya pasó. Elegí otra.');
    const min = minRental(settings, r);
    if (end - start < min)
      throw badRequest(
        `Los equipos se alquilan por ${min === 60 ? '1 hora' : `${min / 60} horas`} como mínimo.`,
      );
    const amount = rentalPrice({ start, end }, machine.pricePerHour);
    if (!(amount > 0))
      throw badRequest('Ese equipo no tiene un precio cargado. Consultalo con la administración.');
    const { _id, name, pricePerHour } = machine;
    return { machine: _id, name, pricePerHour, start, end, amount };
  }

  /**
   * Guarda la máquina mientras se paga. openCheckout(rental, session) crea el cobro, que es el que la retiene
   * el plazo para pagar. Si en ese turno había dejado otra a medio pagar, la suelta.
   */
  async function hold(r, input, openCheckout) {
    const settings = await settingsService.get();
    const rental = await rentalFor(r, input, settings);
    return availabilityDao.withBoxDayLocks([{ boxId: rental.machine, date: r.date }], async (session) => {
      const now = clock();
      await checkoutDao.releaseRentals(r._id, now, session);
      await assertFree([rental], r, { settings, session, within: r._id });
      return openCheckout(
        {
          ...rental,
          date: r.date,
          turn: { start: r.start, end: r.end },
          holdUntil: new Date(now.getTime() + (settings.payWindowMin ?? 15) * 60_000),
        },
        session,
      );
    });
  }

  /** Suelta lo que ese turno tenía a medio pagar. */
  const release = (r) => checkoutDao.releaseRentals(r._id, clock());

  /**
   * Se acreditó el pago: la máquina pasa al turno. Devuelve la reserva, o null si ya no se puede (el turno se
   * canceló o se cambió, o el pago llegó tarde y la máquina la tomó otra profesional).
   */
  async function attach(checkout, payment) {
    const { rental } = checkout;
    const { machine, name, pricePerHour, date, start, end } = rental;
    const entry = {
      machine,
      name,
      pricePerHour,
      start,
      end,
      amount: checkout.amount,
      mpPaymentId: payment.mpPaymentId,
    };
    return availabilityDao.withBoxDayLocks([{ boxId: machine, date }], async (session) => {
      const [r] = await reservationDao.findByIds(checkout.reservations, session);
      // El servidor se cortó después de sumarla y se está repitiendo: ya la tiene.
      if (r?.payments.some((p) => p.mpPaymentId === payment.mpPaymentId)) return r;
      const stillFits = r?.status === 'confirmada' && r.date === date && start >= r.start && end <= r.end;
      if (!stillFits) return null;
      const settings = await settingsService.get();
      if (await findTaken([entry], r, { settings, session, within: r._id })) return null;
      await checkoutDao.endHold(checkout._id, clock(), session); // desde acá la guarda la reserva
      return reservationDao.addMachine(r, entry, payment, session, { waiting: awaitsAnswer(r) });
    });
  }

  /** La máquina alquilada por horas de un turno que empieza a esa hora, o undefined. */
  const findRental = (r, { machineId, start }) =>
    (r.machines ?? []).find((m) => isRented(m) && String(m.machine) === machineId && m.start === start);

  return { assertFree, findTaken, availability, hoursFor, hold, release, attach, findRental };
}
