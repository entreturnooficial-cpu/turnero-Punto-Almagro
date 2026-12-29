import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { checkoutDao } from '../DAO/mongo/checkout-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { machinePrice, machineSpan } from '../utils/agenda.util.js';
import { machineRefundFor } from '../utils/refund-policy.util.js';
import { awaitsAnswer } from '../utils/reservation.util.js';
import { fmtDate, isPast, overlap } from '../utils/time.util.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';

/**
 * Máquinas: en qué horas está tomada cada una y el alquiler por horas.
 *
 * Una máquina se usa siempre en el box de un turno. La que se suma al reservar va por todo el turno; la
 * que se alquila desde «Máquinas» va por las horas que elige la profesional (start y end en la reserva) y
 * se paga aparte, entera. Mientras se paga, la retiene el propio cobro (checkout.rental, hasta holdUntil).
 *
 * Con machinesMove en false (la máquina no se puede pasar de un box a otro en el medio de un turno), queda
 * tomada durante todo el turno de quien la alquiló, aunque la pague menos horas.
 */
export function createMachinesService({ settingsService, availabilityService, clock }) {
  /** Cuándo están tomadas esas máquinas ese día, por un turno o por alguien que la está pagando. */
  async function usesOf(machineIds, date, session = null) {
    const ids = machineIds.map(String);
    const out = [];
    for (const r of await reservationDao.findWithMachines(ids, date, clock(), session)) {
      const turn = { start: r.start, end: r.end };
      for (const m of r.machines)
        if (ids.includes(String(m.machine)))
          out.push({ machine: String(m.machine), reservation: String(r._id), turn, ...machineSpan(turn, m) });
    }
    for (const c of await checkoutDao.findHeldRentals(ids, date, clock(), session)) {
      const { machine, start, end, turn } = c.rental;
      out.push({
        machine: String(machine),
        reservation: String(c.reservations[0]),
        turn: { start: turn.start, end: turn.end },
        start,
        end,
        held: true,
      });
    }
    return out;
  }

  /** ¿Ese uso impide usar la máquina en `span`, dentro de un turno de `turn`? */
  const blocks = (use, { span, turn, reservationId = null }, settings) =>
    settings.machinesMove === false && use.reservation !== reservationId
      ? overlap(use.turn, turn)
      : overlap(use, span);

  /**
   * Corta si alguna de esas máquinas está tomada en las horas en que se quiere usar.
   *  - without: la reserva que se está moviendo (sus máquinas se mueven con ella);
   *  - reservationId: el turno al que se le suma la máquina.
   */
  async function assertFree(
    machines,
    { date, start, end },
    { session = null, without, reservationId, settings: known } = {},
  ) {
    if (!machines.length) return;
    const settings = known ?? (await settingsService.get());
    const turn = { start, end };
    const uses = await usesOf(
      machines.map((m) => m.machine),
      date,
      session,
    );
    for (const m of machines) {
      const want = {
        span: machineSpan(turn, m),
        turn,
        reservationId: reservationId && String(reservationId),
      };
      const taken = uses.some(
        (u) =>
          u.machine === String(m.machine) &&
          !(without && u.reservation === String(without)) &&
          blocks(u, want, settings),
      );
      if (taken)
        throw conflict(`${m.name ?? 'Una máquina'} ya está reservada el ${fmtDate(date)} en ese horario.`);
    }
  }

  /** Máquinas activas y si están libres durante todo ese horario (para sumarlas al reservar). */
  async function availability({ date, start, end }) {
    const [list, settings] = [await catalogDao.listMachines(), await settingsService.get()];
    const uses = await usesOf(
      list.map((m) => m._id),
      date,
    );
    const turn = { start, end };
    return list.map((m) => ({
      ...m.toJSON(),
      available: !uses.some((u) => u.machine === String(m._id) && blocks(u, { span: turn, turn }, settings)),
    }));
  }

  async function activeMachine(id) {
    const machine = await catalogDao.findMachine(id);
    if (!machine?.active) throw badRequest('Esa máquina ya no está para alquilar.');
    return machine;
  }

  /** Lo mínimo que se alquila en ese turno, en minutos (si el turno es más corto, todo el turno). */
  const minimum = (settings, r) => Math.min((settings.machineMinHours ?? 1) * 60, r.end - r.start);

  function assertRentable(r) {
    if (r.status !== 'confirmada')
      throw badRequest('Para alquilar una máquina, el turno tiene que estar confirmado.');
    if (isPast(r.date, r.end, availabilityService.now())) throw badRequest('Ese turno ya pasó.');
  }

  /**
   * Las horas de un turno para alquilar una máquina: cuáles no se pueden elegir (sin decir quién la tiene)
   * y cuáles ya son de este turno.
   */
  async function hoursFor(r, machineId) {
    assertRentable(r);
    const machine = await activeMachine(machineId);
    const settings = await settingsService.get();
    const turn = { start: r.start, end: r.end };
    const now = availabilityService.now();
    const own = String(r._id);
    const uses = await usesOf([machine._id], r.date);
    const clip = (u) => ({ start: Math.max(u.start, r.start), end: Math.min(u.end, r.end) });
    const busy = uses
      // Lo que ella misma dejó a medio pagar no la frena: si elige de nuevo, eso se suelta.
      .filter((u) => u.reservation !== own && blocks(u, { span: turn, turn, reservationId: own }, settings))
      .map((u) => (settings.machinesMove === false ? { ...turn } : clip(u)));
    return {
      machine: { id: String(machine._id), name: machine.name, pricePerHour: machine.pricePerHour },
      ...turn,
      busy,
      mine: uses.filter((u) => u.reservation === own && !u.held).map(clip),
      ...(r.date === now.date && now.min > r.start && { passed: now.min }), // hasta qué hora ya pasó
      minMinutes: minimum(settings, r),
      removable: machineRefundFor(settings, r, { amount: 0 }, now).allowed, // si la alquila, ¿después la puede quitar?
    };
  }

  /**
   * Retiene la máquina esas horas mientras se paga: crea el cobro, que es lo que la guarda. payer: con qué se
   * cobra (provider y mpAccount). Si en ese turno había dejado otra a medio pagar, la suelta.
   */
  async function hold(r, { machineId, start, end }, payer) {
    assertRentable(r);
    const machine = await activeMachine(machineId);
    const settings = await settingsService.get();
    if (start < r.start || end > r.end) throw badRequest('Elegí horas que estén dentro de tu turno.');
    if (isPast(r.date, start, availabilityService.now())) throw badRequest('Esa hora ya pasó. Elegí otra.');
    const min = minimum(settings, r);
    if (end - start < min)
      throw badRequest(
        `Las máquinas se alquilan por ${min / 60} ${min === 60 ? 'hora' : 'horas'} como mínimo.`,
      );
    const amount = machinePrice({ start, end }, machine.pricePerHour);
    if (!(amount > 0))
      throw badRequest('Esa máquina no tiene un precio cargado. Consultalo con la administración.');
    const entry = {
      machine: machine._id,
      name: machine.name,
      pricePerHour: machine.pricePerHour,
      start,
      end,
    };

    return availabilityDao.withBoxDayLocks([{ boxId: machine._id, date: r.date }], async (session) => {
      const now = clock();
      await checkoutDao.releaseRentals(r._id, now, session);
      await assertFree([entry], r, { session, reservationId: r._id, settings });
      return checkoutDao.create(
        {
          tenant: r.tenant._id ?? r.tenant,
          reservations: [r._id],
          kind: 'maquina',
          amount,
          amountEach: amount,
          ...payer,
          rental: {
            ...entry,
            date: r.date,
            turn: { start: r.start, end: r.end },
            holdUntil: new Date(now.getTime() + (settings.payWindowMin ?? 15) * 60_000),
          },
        },
        session,
      );
    });
  }

  /**
   * Se acreditó el pago: suma la máquina al turno. Devuelve la reserva, o null si ya no se puede (el turno se
   * canceló o se cambió de día, o el pago llegó tarde y la máquina la tomó otra profesional).
   */
  async function attach(checkout, payment) {
    const { machine, name, pricePerHour, date, start, end } = checkout.rental;
    const entry = { machine, name, pricePerHour, start, end, amount: checkout.amount };
    return availabilityDao.withBoxDayLocks([{ boxId: machine, date }], async (session) => {
      const [r] = await reservationDao.findByIds(checkout.reservations, session);
      if (!r || r.status !== 'confirmada' || r.date !== date || start < r.start || end > r.end) return null;
      const settings = await settingsService.get();
      const own = String(r._id);
      const want = { span: { start, end }, turn: { start: r.start, end: r.end }, reservationId: own };
      const taken = (await usesOf([machine], date, session)).some(
        // Este mismo cobro (y otro que haya abierto para el mismo turno) no cuenta.
        (u) => !(u.held && u.reservation === own) && blocks(u, want, settings),
      );
      if (taken) return null;
      return reservationDao.addMachine(r, entry, payment, session, { waiting: awaitsAnswer(r) });
    });
  }

  return { assertFree, availability, hoursFor, hold, attach };
}
