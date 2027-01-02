import { randomUUID } from 'node:crypto';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { checkoutDao } from '../DAO/mongo/checkout-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { catalogDao, legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { ReservationDto } from '../DTOs/reservation.dto.js';
import { isSlotFree, priceForBox, quote } from '../utils/agenda.util.js';
import {
  addDays,
  daysUntil,
  fmtDate,
  isPast,
  localNow,
  minToStr,
  overlap,
  startOfWeek,
  weekday,
} from '../utils/time.util.js';
import {
  teReservaronUnTurno,
  turnoAnotado,
  reservaCambiadaDeDia,
  reservaCambiadaParaAdmin,
  cambioDeBoxParaConfirmar,
  cambioDeBoxConfirmado,
} from '../utils/mail-templates.util.js';
import { money } from '../utils/money.util.js';
import { isRented, rentedTotal } from '../utils/machine.util.js';
import { countedFrom, daysText } from '../utils/refund-policy.util.js';
import { answered, awaitsAnswer } from '../utils/reservation.util.js';
import {
  ABANDONED_WINDOW_HOURS,
  FIXED_WEEKS,
  HOLD_GRACE_MINUTES,
  LATE_DAYS,
  MAX_ABANDONED_HOLDS,
  MAX_UNPAID_HOLDS,
} from '../utils/constants/reservation.constants.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../handlers/errors/custom-error.js';

export const privacyRequired = () =>
  new AppError(409, 'PRIVACY_REQUIRED', 'Para reservar, leé y aceptá el aviso de datos personales.');

/** La página vuelve a mostrar cuánto se puede pagar, con lo que haya cambiado. */
const noDeposit = (message) => new AppError(409, 'DEPOSIT_NOT_ALLOWED', message);
/** La página se queda con el precio nuevo del turno (sin las máquinas) y lo muestra antes de cobrar. */
const priceChanged = (what, price) =>
  new AppError(409, 'PRICE_CHANGED', `${what} Revisalo y elegí de nuevo cuánto pagar.`, { price });
/** La página destilda los términos: los que había aceptado eran otros. */
const termsChanged = () =>
  new AppError(
    409,
    'TERMS_CHANGED',
    'Los términos y condiciones cambiaron. Volvé a leerlos y aceptalos para reservar.',
  );
/** La página saca ese día de la reserva. own: si el que lo tiene es un turno suyo; many: si iba con otros. */
function slotTaken(date, { own, many }) {
  const unpaid = own?.status === 'pendiente_pago' ? ' y falta pagarlo' : '';
  const rest = many ? 'Lo sacamos de la reserva: revisá el monto antes de pagar.' : 'Elegí otro.';
  const message = own
    ? `El turno del ${fmtDate(date)} ya es tuyo: está en Mis reservas${unpaid}.`
    : `El horario del ${fmtDate(date)} ya no está disponible. ${rest}`;
  return new AppError(409, 'SLOT_TAKEN', message, { date });
}
/** ¿Se le mostró otra cosa? Un peso de diferencia puede ser del redondeo. */
const differs = (shown, now) => shown !== undefined && Math.abs(shown - now) > 1;
/** ¿Son las mismas fechas, o las mismas máquinas? En cualquier orden, sin repetidas. */
const sameSet = (a, b) => a.length === b.length && new Set([...a, ...b].map(String)).size === a.length;

/** Las semanas que faltan para que cada día de la semana de dates sea un turno fijo entero (FIXED_WEEKS). */
function missingWeeks(dates) {
  const chosen = new Set(dates);
  const firsts = new Map();
  for (const d of [...dates].sort()) if (!firsts.has(weekday(d))) firsts.set(weekday(d), d);
  return [...firsts.values()]
    .flatMap((first) => Array.from({ length: FIXED_WEEKS }, (_, i) => addDays(first, i * 7)))
    .filter((d) => !chosen.has(d));
}

export function createBookingsService({
  settingsService,
  availabilityService,
  machinesService,
  notifier,
  clock,
  hooks = {},
  refundsService,
  invoicesService,
  answerLink,
  canCharge, // ¿se le puede pagar por Mercado Pago? (payments.service.js)
}) {
  const toDto = (r) => new ReservationDto(r, availabilityService.now());

  /** Precio por hora de una profesional en un box: el que arregló con la administradora o, si no, el del box. */
  const priceFor = (tenant, settings, box) => priceForBox(box, settings.pricePerHour, tenant.agreedPrice);

  /** Último día que se puede reservar: el domingo de la semana N contando desde esta. */
  const lastBookableDate = (settings) =>
    addDays(startOfWeek(availabilityService.now().date), (settings.bookingWeeksAhead ?? 8) * 7 + 6);

  function assertWithinHorizon(settings, dates) {
    const last = lastBookableDate(settings);
    const far = dates.find((d) => d > last);
    if (far)
      throw badRequest(`Todavía no se puede reservar tan adelante: se puede hasta el ${fmtDate(last)}.`);
  }

  /** Máquinas pedidas: activas, sin repetir; devuelve lo que se guarda en la reserva. */
  async function machinesFor(machineIds = []) {
    if (!machineIds.length) return [];
    const ids = [...new Set(machineIds)];
    const found = await catalogDao.findMachines(ids);
    const gone = ids.find((id) => !found.some((m) => String(m._id) === id));
    if (gone) {
      const name = (await catalogDao.findMachine(gone))?.name;
      // Con un 409 la página vuelve a pedir los equipos, y ese ya no está.
      throw conflict(
        `${name ? `El equipo «${name}»` : 'Un equipo de los que elegiste'} ya no se alquila y lo sacamos de la reserva. Revisá el monto antes de pagar.`,
      );
    }
    return found.map((m) => ({ machine: m._id, name: m.name, pricePerHour: m.pricePerHour }));
  }

  /**
   * Desde cuántos turnos juntos se puede dejar seña (depositFrom): con menos, se paga el total. Por ejemplo 4: quien
   * fija el turno 4 semanas deja la seña y quien reserva uno suelto lo paga entero. 1 = siempre; null = nunca.
   * En un turno fijo, las semanas que se saltean porque ese horario está ocupado o cerrado también cuentan: no las dejó
   * afuera ella. Las que todavía no se pueden reservar, no: esos turnos no los va a tener. Y uno solo es siempre un turno
   * suelto.
   */
  async function assertDepositFrom(settings, { boxId, dates, start, end, payType }) {
    const from = settings.depositFrom;
    if (payType !== 'sena' || from === undefined) return;
    if (from === null) throw noDeposit('Las reservas se pagan completas. Para reservar, pagá el total.');
    if (dates.length >= from) return;
    if (dates.length > 1) {
      const last = lastBookableDate(settings);
      const isFree = async (date) =>
        isSlotFree(await availabilityService.dayInput(boxId, date, { settings }), start, end);
      let skipped = 0;
      for (const date of missingWeeks(dates)) if (date <= last && !(await isFree(date))) skipped++;
      if (dates.length + skipped >= from) return;
    }
    throw noDeposit(
      `Con seña se reservan ${from} turnos o más juntos. Para reservar ${dates.length > 1 ? `estos ${dates.length}` : 'este'}, pagá el total.`,
    );
  }

  /**
   * Regla de saldos (maxBalances): cuántos turnos puede tener una profesional sin terminar de pagar.
   *  - null: sin tope.
   *  - Con tope, si tiene el saldo de un turno que ya pasó, no reserva nada hasta pagarlo.
   *  - 0: uno a la vez (mientras haya uno señado sin terminar de pagar, no reserva otro, ni pagándolo entero).
   *  - N: al llegar al tope puede seguir reservando, pero pagando el total.
   * Si la seña es solo para quien reserva varios juntos (depositFrom), esos cuentan como uno: si no, una regla
   * anularía a la otra.
   */
  async function assertBalances(tenant, settings, payType, count) {
    const limit = settings.maxBalances;
    if (limit === null || limit === undefined) return;
    const owing = await reservationDao.findOwing(tenant._id, clock());
    const now = availabilityService.now();
    if (owing.some((r) => r.status === 'confirmada' && isPast(r.date, r.end, now))) {
      throw conflict(
        'Tenés el saldo de un turno que ya pasó sin pagar. Pagalo en Mis reservas para volver a reservar.',
      );
    }
    const together = (settings.depositFrom ?? 1) > 1;
    const owed = together ? new Set(owing.map((r) => r.groupId ?? String(r._id))).size : owing.length;
    const adding = together ? 1 : count;
    if (limit === 0) {
      if (owing.length)
        throw conflict(
          owing.length > 1
            ? `Tenés ${owing.length} turnos sin terminar de pagar. Pagalos en Mis reservas para reservar otro.`
            : 'Tenés un turno sin terminar de pagar. Pagalo en Mis reservas para reservar otro.',
        );
      if (payType === 'sena' && adding > 1) {
        throw conflict('Con seña se reserva un turno por vez. Para reservar varios juntos, pagá el total.');
      }
      return;
    }
    if (payType === 'sena' && owed + adding > limit) {
      if (together)
        throw conflict(
          `Con seña podés tener hasta ${limit} ${limit > 1 ? 'reservas' : 'reserva'} con saldo pendiente (ya tenés ${owed}). Pagá esta completa o saldá una antes.`,
        );
      throw conflict(
        count > 1
          ? `Con seña podés tener hasta ${limit} ${limit > 1 ? 'turnos' : 'turno'} con saldo pendiente${owing.length ? ` (ya tenés ${owing.length})` : ''}. Para reservar estos ${count} juntos, pagá el total.`
          : 'Llegaste al tope de turnos con saldo pendiente: pagá este turno completo o saldá uno antes.',
      );
    }
  }

  /** Si dejó varias reservas sin pagar hace poco, tiene que esperar para retener otra (ver MAX_ABANDONED_HOLDS). */
  async function assertNotAbandoning(tenant) {
    const now = clock();
    const windowMs = ABANDONED_WINDOW_HOURS * 3600_000;
    const list = await reservationDao.findUnpaidHoldsSince(tenant._id, new Date(now - windowMs), now);
    if (!list.length) return;
    const checkouts = await checkoutDao.findForReservations(list.map((r) => r._id));
    /** No pudo pagarla: Mercado Pago no dio el link, rechazó el pago o lo dejó en revisión. Esa no la dejó ella. */
    const couldNotPay = (r) => {
      const own = checkouts.filter((c) => c.reservations.some((id) => String(id) === String(r._id)));
      return !own.some((c) => c.url) || own.some((c) => c.lastPaymentStatus);
    };
    const abandoned = new Map(); // las que se hicieron juntas cuentan una sola vez
    for (const r of list) {
      if (r.status === 'cancelada' && r.cancel.at - r.heldFrom <= HOLD_GRACE_MINUTES * 60_000) continue;
      if (couldNotPay(r)) continue;
      abandoned.set(r.groupId ?? String(r._id), r.heldFrom.getTime());
    }
    if (abandoned.size < MAX_ABANDONED_HOLDS) return;
    const nth = [...abandoned.values()].sort((a, b) => b - a)[MAX_ABANDONED_HOLDS - 1];
    // Un minuto más, porque se muestra sin los segundos.
    const until = localNow(new Date(nth + windowMs + 60_000));
    throw conflict(
      `Dejaste ${abandoned.size} reservas sin pagar hace poco. Vas a poder reservar de nuevo a las ${minToStr(until.min)}. Si necesitás el turno antes, escribile a la administración.`,
    );
  }

  /**
   * La misma reserva, pedida de nuevo porque la respuesta se perdió (se quedó sin señal justo al confirmar): sigue con la
   * que ya quedó guardada, en vez de decirle que el turno no está. Tiene que ser igual en todo, también en lo que se le
   * mostró que iba a pagar.
   */
  async function findSameHeld(
    tenant,
    { boxId, dates, start, end, payType, machineIds = [], total, deposit },
  ) {
    const held = await reservationDao.findHeld(tenant._id, { boxId, start, end }, clock());
    const isSame = (rs) => {
      const [r] = rs;
      const days = rs.map((x) => x.date);
      const machines = r.machines.map((m) => m.machine);
      if (r.payType !== payType || differs(total, r.total)) return false;
      if (payType === 'sena' && differs(deposit, r.deposit)) return false;
      return sameSet(days, dates) && sameSet(machines, [...new Set(machineIds)]);
    };
    // Las que se hicieron juntas van juntas.
    return [...Map.groupBy(held, (r) => r.groupId ?? String(r._id)).values()].find(isSame);
  }

  async function assertPrivacy(tenant, settings) {
    if (!(await legalDao.findConsent(tenant._id, settings.privacyVersion ?? 1))) throw privacyRequired();
  }

  /**
   * Reserva de una profesional: uno o varios días del mismo box y horario (la reserva fija semanal,
   * días sueltos sumados con "Agregar días", o esos días repetidos varias semanas), en un solo pago.
   * El precio sale del servidor (el del box, más las máquinas). El turno queda
   * retenido payWindowMin minutos hasta que se pague por Mercado Pago.
   */
  async function book(tenant, input) {
    const {
      boxId,
      dates,
      start,
      end,
      payType,
      method,
      termsVersion,
      service = '',
      machineIds = [],
      total,
      deposit,
    } = input;
    const held = await findSameHeld(tenant, input);
    if (held) {
      const [r] = held;
      return {
        reservations: held.map(toDto),
        amountDue: (payType === 'total' ? r.total : r.deposit) * held.length,
      };
    }
    const settings = await settingsService.get();
    if (termsVersion !== settings.termsVersion) throw termsChanged();
    await assertPrivacy(tenant, settings);
    const box = await availabilityService.activeBox(boxId);
    assertWithinHorizon(settings, dates);
    const holds = await reservationDao.countActiveHolds(tenant._id, clock());
    if (holds + dates.length > MAX_UNPAID_HOLDS) {
      throw conflict('Tenés reservas sin pagar. Terminá de pagarlas o cancelalas antes de reservar otras.');
    }
    await assertNotAbandoning(tenant);
    await assertDepositFrom(settings, { boxId, dates, start, end, payType });
    await assertBalances(tenant, settings, payType, dates.length);
    const machines = await machinesFor(machineIds);
    const pricePerHour = priceFor(tenant, settings, box);
    const q = quote(settings, start, end, { pricePerHour, machines });
    const price = quote(settings, start, end, { pricePerHour }).total;
    if (differs(total, q.total))
      throw priceChanged(`El precio cambió recién: ahora el turno sale ${money(q.total)}.`, price);
    if (payType === 'sena' && differs(deposit, q.deposit))
      throw priceChanged(`La seña cambió recién: ahora es de ${money(q.deposit)} por turno.`, price);
    const toPay = payType === 'total' ? q.total : q.deposit;
    const groupId = dates.length > 1 ? randomUUID() : undefined;
    const locks = dates.flatMap((date) => [
      { boxId, date },
      ...machines.map((m) => ({ boxId: m.machine, date })), // una máquina tampoco puede estar en dos reservas
    ]);

    const created = await availabilityDao.withBoxDayLocks(locks, async (session) => {
      for (const date of dates) {
        const day = await availabilityService.dayInput(boxId, date, { session, settings });
        if (!isSlotFree(day, start, end)) {
          const own = day.reservations.find(
            (r) => String(r.tenant) === String(tenant._id) && overlap(r, { start, end }),
          );
          throw slotTaken(date, { own, many: dates.length > 1 });
        }
        await machinesService.assertFree(machines, { date, start, end }, { session, settings });
      }
      const heldFrom = clock();
      const holdUntil = new Date(heldFrom.getTime() + (settings.payWindowMin ?? 15) * 60 * 1000);
      return reservationDao.createMany(
        dates.map((date) => ({
          tenant: tenant._id,
          box: boxId,
          date,
          start,
          end,
          payType,
          method,
          total: q.total,
          deposit: q.deposit,
          pricePerHour,
          service: service.trim(),
          machines,
          paid: 0,
          status: 'pendiente_pago',
          heldFrom,
          holdUntil,
          groupId,
          termsVersionAccepted: settings.termsVersion,
          payments: [],
        })),
        session,
      );
    });
    await reservationDao.populateBox(created);
    return { reservations: created.map(toDto), amountDue: toPay * created.length };
  }

  /** A qué horas de un turno suyo puede alquilar una máquina. */
  async function machineHours(viewer, id, machineId) {
    return machinesService.hoursFor(await getFor(viewer, id), machineId);
  }

  async function mine(tenant) {
    return (await reservationDao.findByTenant(tenant._id)).map(toDto);
  }

  async function list(filters) {
    return (await reservationDao.findMany(filters)).map(toDto);
  }

  /** Busca una reserva que el usuario puede ver: la suya, o cualquiera si es la admin. */
  async function getFor(viewer, id) {
    const r = await reservationDao.findById(id);
    if (!r) throw notFound('No encontramos esa reserva.');
    if (viewer.role !== 'admin' && String(r.tenant._id) !== String(viewer._id)) {
      throw forbidden('Esa reserva no es tuya.');
    }
    return r;
  }

  /**
   * Reserva cargada por la administradora para un inquilino (adminBook de la demo): por ejemplo,
   * alguien que pagó en efectivo. Queda confirmada; si no cobró todo, queda el saldo.
   * late: para anotar un turno que ya empezó o ya pasó y que nadie había reservado. Tiene que ser uno de la agenda, sin
   * nada encima, y sale al precio de hoy. Si todavía no empezó, es una reserva como cualquiera.
   * total y deposit: lo que se le mostró que sale. Si ya no es eso, no se carga: quedaba anotada una plata que no cobró.
   * invoiced: esa fecha ya se le había facturado, así que este turno va en otra factura. mailed: si salió el mail.
   */
  async function adminBook({
    tenantId,
    boxId,
    date,
    start,
    end,
    charge,
    method,
    service = '',
    late,
    total,
    deposit,
  }) {
    const tenant = await userDao.findById(tenantId);
    if (!tenant || tenant.role !== 'tenant') throw notFound('No encontramos a ese profesional.');
    if (tenant.status !== 'aprobado') throw badRequest('Ese profesional no tiene la cuenta aprobada.');
    const now = availabilityService.now();
    const isLate = Boolean(late) && isPast(date, start, now);
    if (isLate && date < addDays(now.date, -LATE_DAYS))
      throw badRequest('Ese turno es de hace más de un año: ya no se puede cargar.');
    const settings = await settingsService.get();
    const box = await availabilityService.activeBox(boxId);
    const pricePerHour = priceFor(tenant, settings, box);
    const q = quote(settings, start, end, { pricePerHour });
    if (differs(total, q.total))
      throw conflict(`El precio cambió recién: ahora el turno sale ${money(q.total)}. Revisalo.`);
    if (charge === 'sena' && differs(deposit, q.deposit))
      throw conflict(`La seña cambió recién: ahora es de ${money(q.deposit)}. Revisala.`);
    const paid = charge === 'total' ? q.total : charge === 'sena' ? q.deposit : 0;
    const invoiced = isLate && (await invoicesService.isBilled(tenant._id, date));
    const [r] = await availabilityDao.withBoxDayLocks([{ boxId, date }], async (session) => {
      const input = await availabilityService.dayInput(boxId, date, { session, settings });
      if (!isSlotFree(input, start, end, { late: isLate }))
        throw conflict(
          isLate
            ? 'Ese horario ya no está vacío. Mirá la agenda: puede que ya lo hayas cargado.'
            : 'Ese horario ya no está libre.',
        );
      return reservationDao.createMany(
        [
          {
            tenant: tenant._id,
            box: boxId,
            date,
            start,
            end,
            payType: charge === 'total' ? 'total' : 'sena',
            method,
            total: q.total,
            deposit: q.deposit,
            pricePerHour,
            service: service.trim(),
            paid,
            status: 'confirmada',
            byAdmin: true,
            ...(isLate && { late: true }),
            payments: paid ? [{ kind: charge, method, amount: paid, status: 'aprobado', at: clock() }] : [],
          },
        ],
        session,
      );
    });
    await reservationDao.populateBox([r]);
    const mail = isLate
      ? turnoAnotado(tenant, r, { online: await canCharge(), today: now.date })
      : teReservaronUnTurno(tenant, r);
    const mailed = await notifier.notify(tenant, ...mail);
    return { reservation: toDto(r), mailed, ...(invoiced && { invoiced }) };
  }

  /** ¿Vuelve al box que había elegido la profesional? (La pasaron por un imprevisto y todavía no respondió.) */
  const isComingBack = (r, boxId) =>
    awaitsAnswer(r) &&
    String(r.boxChange.from.box) === String(boxId) &&
    String(r.box._id ?? r.box) !== String(boxId);

  /**
   * La seña de ese turno si pasa a salir total: la misma parte del precio que era antes. Las máquinas alquiladas por
   * horas no cuentan: no llevan seña.
   */
  function depositAt(r, total) {
    const rented = rentedTotal(r);
    const before = r.total - rented;
    return Number.isFinite(r.deposit) && before > 0
      ? Math.round((r.deposit * (total - rented)) / before)
      : r.deposit;
  }

  /**
   * Lo que sale ese turno (mismas horas y máquinas) en un box, con los precios de hoy, y su seña. Si vuelve al que
   * había elegido la profesional, lo que le salía.
   */
  function priceInBox(r, box, tenant, settings) {
    if (isComingBack(r, box._id)) {
      const { total, pricePerHour, deposit } = r.boxChange.from;
      return { total, pricePerHour, deposit: deposit ?? r.deposit };
    }
    const pricePerHour = priceFor(tenant, settings, box);
    const { total } = quote(settings, r.start, r.end, { pricePerHour, machines: r.machines });
    return { total, pricePerHour, deposit: depositAt(r, total) };
  }

  /** Cuánto saldría una reserva en cada box: { [boxId]: total }. */
  async function boxPrices(id) {
    const r = await reservationDao.findById(id);
    if (!r) throw notFound('No encontramos esa reserva.');
    const [settings, tenant, boxes] = await Promise.all([
      settingsService.get(),
      userDao.findById(r.tenant._id),
      boxDao.findAll(),
    ]);
    return Object.fromEntries(
      boxes.map((box) => [String(box._id), priceInBox(r, box, tenant, settings).total]),
    );
  }

  /**
   * El precio nuevo al pasar la administradora un turno a otro box (null si queda el que tenía):
   *  - box más barato: el turno baja a ese precio y lo que ya pagó de más se devuelve (refund);
   *  - box más caro: no se le cobra de más, salvo que ella mande el precio nuevo porque el cambio lo
   *    pidió la profesional;
   *  - el que había elegido la profesional, si la pasaron por un imprevisto y no respondió: vuelve al precio que
   *    tenía, la mueva quien la mueva.
   * Se calcula acá y newTotal tiene que coincidir: así nunca se mueve plata que ella no vio.
   */
  async function newPrice(viewer, r, box, settings, newTotal) {
    const sent = newTotal !== undefined;
    const comingBack = isComingBack(r, box._id);
    if (viewer.role !== 'admin') {
      if (sent) throw forbidden('El precio del turno lo cambia la administración.');
      if (!comingBack) return null;
    }
    if (String(r.box._id ?? r.box) === String(box._id)) {
      if (sent) throw badRequest('El precio solo cambia al pasar el turno a otro consultorio.');
      return null;
    }
    const price = priceInBox(r, box, await userDao.findById(r.tenant._id), settings);
    if (sent && price.total !== newTotal)
      throw conflict('El precio de ese consultorio cambió mientras elegías. Revisalo de nuevo.');
    if (!sent && !comingBack) {
      if (price.total < r.total)
        throw conflict(
          `En ${box.name} ese turno sale menos (${money(price.total)}). Actualizá la página y elegilo de nuevo.`,
        );
      return null;
    }
    if (price.total === r.total) return null;
    const refund = Math.max(0, r.paid - price.total);
    return { ...price, paidBefore: r.paid, paid: r.paid - refund, refund };
  }

  /**
   * Lo que queda anotado del cambio de box al mover un turno:
   *  - la administradora lo pasa a otro box por un imprevisto: la profesional tiene que decir si le sirve.
   *    Si ya se lo había movido, el turno que cuenta como "el de ella" es el primero;
   *  - lo pidió la profesional, o la administradora lo deja donde estaba: no hay nada que confirmar;
   *  - la profesional elige otro día porque no le servía: es su respuesta.
   */
  function boxChangeAfter(r, to, { isAdmin, requested }) {
    if (!isAdmin) return answered(r, 'cambiado', clock()) ?? undefined;
    const waiting = awaitsAnswer(r);
    const sameBox = String(r.box._id ?? r.box) === String(to.box);
    if (sameBox && !waiting) return undefined;
    if (requested) return null;
    const from = waiting
      ? r.boxChange.from
      : {
          box: r.box._id ?? r.box,
          date: r.date,
          start: r.start,
          end: r.end,
          total: r.total,
          pricePerHour: r.pricePerHour,
          deposit: r.deposit,
        };
    if (String(from.box) === String(to.box) && from.date === to.date && from.start === to.start) return null;
    return { status: 'pendiente', from, at: clock() };
  }

  /**
   * Cambiar un turno de día (o de horario/box). La profesional: solo turnos confirmados, rescheduleMax
   * veces, hasta rescheduleDaysBefore días antes, con la misma duración y en su mismo box. La
   * administradora mueve cualquier turno activo, también a otro box (ver newPrice), sin gastarle el
   * cambio. Lo pagado sigue valiendo y las máquinas se mueven con él; las alquiladas por horas, a la misma
   * altura del turno (si la tenía las dos últimas horas, sigue siendo las dos últimas).
   * Si la pasaron de box por un imprevisto y no le sirve (ver boxChangeAfter), la profesional lo mueve sin
   * esos límites, en el box nuevo o en el que había elegido (salvo ese mismo día, que es el del problema).
   * Para la devolución, los días se cuentan desde la fecha más temprana que tuvo por cambios de ella. Si la
   * administradora se lo adelanta sin que lo haya pedido, no pierde la anticipación que tenía, ni para la devolución ni
   * para cambiarlo de día: se cuenta desde la fecha de antes (noticeFrom), hasta que el turno se vuelva a mover.
   */
  async function reschedule(viewer, id, { boxId, date, start, end, newTotal, requested }) {
    const r = await getFor(viewer, id);
    const isAdmin = viewer.role === 'admin';
    const answering = !isAdmin && awaitsAnswer(r);
    if (requested !== undefined && !isAdmin) throw forbidden('Eso lo indica la administración.');
    const settings = await settingsService.get();
    const now = availabilityService.now();
    if (r.status !== 'confirmada') {
      throw badRequest('Ese turno ya no se puede cambiar de día.');
    }
    if (isPast(r.date, r.start, now)) throw badRequest('Ese turno ya empezó: no se puede cambiar.');
    if (end - start !== r.end - r.start)
      throw badRequest('El turno nuevo tiene que durar lo mismo que el que tenés.');
    const fromBox = r.box._id ?? r.box;
    if (String(fromBox) === String(boxId) && r.date === date && r.start === start) {
      throw badRequest('Es el mismo día y horario que ya tenés.');
    }
    if (isPast(date, start, now)) throw badRequest('Ese horario ya pasó.');
    const had = r.noticeFrom?.date ? r.noticeFrom : r; // la fecha que tenía, si la administradora se lo adelantó
    if (answering) assertWithinHorizon(settings, [date]);
    if (!isAdmin && !answering) {
      const max = settings.rescheduleMax ?? 0;
      if (!max) throw badRequest('En Punto Almagro los turnos no se cambian de día.');
      if ((r.rescheduleCount ?? 0) >= max) {
        throw badRequest(
          max === 1 ? 'Ese turno ya lo cambiaste de día.' : 'Ya usaste los cambios de día de ese turno.',
        );
      }
      const days = settings.rescheduleDaysBefore ?? 0;
      if (daysUntil(had.date, had.start, now) < days) {
        throw badRequest(
          `Ya es tarde para cambiar ese turno de día: se puede hasta ${daysText(days)} antes.`,
        );
      }
      assertWithinHorizon(settings, [date]);
    }
    // La profesional cambia el día o el horario, no el box: cada uno vale distinto según cómo está equipado.
    // La administradora sí lo puede mover a otro (lo decide ella).
    const own = answering ? r.boxChange.from : null;
    if (own && String(own.box) === String(boxId) && own.date === date) {
      throw badRequest('Ese día no se puede usar ese consultorio por el imprevisto. Elegí otro día.');
    }
    if (!isAdmin && ![fromBox, own?.box].some((b) => String(b) === String(boxId))) {
      throw badRequest(
        'El cambio es dentro del mismo consultorio que reservaste. Si necesitás otro, pedíselo a la administración.',
      );
    }
    const box = await availabilityService.activeBox(boxId);
    const price = await newPrice(viewer, r, box, settings, newTotal);
    const comingBack = isComingBack(r, boxId);
    // Si paga más, es porque lo pidió ella (o vuelve a lo que había elegido): por un imprevisto nunca se le cobra de más.
    const wanted = requested ?? (newTotal !== undefined && newTotal > r.total && !comingBack);
    if (price?.total > r.total && isAdmin && !wanted && !comingBack)
      throw badRequest('Si el cambio es por un imprevisto, no se le cobra de más.');
    const machines = (r.machines ?? []).map((m) => ({
      machine: m.machine,
      name: m.name,
      pricePerHour: m.pricePerHour,
      ...(isRented(m) && {
        start: m.start + start - r.start,
        end: m.end + start - r.start,
        amount: m.amount,
        mpPaymentId: m.mpPaymentId,
      }),
    }));
    const locks = [
      { boxId: fromBox, date: r.date },
      { boxId, date },
      ...machines.map((m) => ({ boxId: m.machine, date })),
    ];
    const from = { box: fromBox, date: r.date, start: r.start, end: r.end };
    const to = { box: boxId, date, start, end };
    const isBefore = (a, b) => a.date < b.date || (a.date === b.date && a.start < b.start);
    const counted = countedFrom(r);
    const policyFrom =
      isAdmin || answering ? r.policyFrom : isBefore(to, counted) ? { date, start } : counted;
    const noticeFrom = isAdmin && !wanted && isBefore(to, had) ? { date: had.date, start: had.start } : null;
    const boxChange = boxChangeAfter(r, to, { isAdmin, requested: wanted });

    let refunds = [];
    let undone = 0;
    const moved = await availabilityDao.withBoxDayLocks(locks, async (session) => {
      const input = await availabilityService.dayInput(boxId, date, { session, settings });
      input.reservations = input.reservations.filter((x) => String(x._id) !== String(r._id));
      if (!isSlotFree(input, start, end))
        throw conflict(`El horario del ${fmtDate(date)} ya no está disponible. Elegí otro.`);
      await machinesService.assertFree(machines, { date, start, end }, { session, settings, moving: r._id });
      undone =
        comingBack && price ? await refundsService.undoBoxChange(r._id, price.total - r.total, session) : 0;
      const saved = await reservationDao.moveTo(
        r._id,
        from,
        to,
        {
          from,
          to,
          ...(price && {
            price: { from: r.total, to: price.total, ...(price.refund && { refund: price.refund }) },
          }),
          by: isAdmin ? 'admin' : 'tenant',
          at: clock(),
        },
        {
          policyFrom,
          noticeFrom,
          countIt: !isAdmin && !answering,
          price: price && { ...price, paid: price.paid + undone },
          boxChange,
          machines,
        },
        session,
      );
      // Si no se pudo mover, tampoco se toca lo que había para devolver.
      if (!saved) throw conflict('La reserva cambió mientras la movías. Revisala de nuevo.');
      // La devolución se anota junto con el cambio: no puede quedar una cosa sin la otra.
      refunds = price?.refund ? await refundsService.planBoxChange(r, price.refund, session) : [];
      return saved;
    });
    await reservationDao.populateBox([moved]);
    const tenant = r.tenant;
    const before = { ...from, box: r.box, total: r.total, refund: price?.refund ?? 0, undone };
    const pay = { online: await canCharge() };
    await notifier.notify(
      tenant,
      ...(isAdmin && awaitsAnswer(moved)
        ? cambioDeBoxParaConfirmar(tenant, before, moved, answerLink(moved), pay)
        : reservaCambiadaDeDia(tenant, before, moved, isAdmin, pay)),
    );
    if (!isAdmin) await notifier.notifyAdmins(...reservaCambiadaParaAdmin(tenant, before, moved, answering));
    await refundsService?.processNow(refunds);
    // Si la pasó por un problema en el consultorio, ese día ahí no se le ofrece a quien lo esperaba: lo pagaba y no se podía usar.
    const broken =
      boxChange?.status === 'pendiente' &&
      String(boxChange.from.box) === String(fromBox) &&
      boxChange.from.date === r.date;
    if (!broken) await hooks.slotFreed?.(fromBox, r.date);
    return toDto(moved);
  }

  /** La profesional acepta el box al que la pasaron por un imprevisto (el cambio que vio: at). */
  async function confirmBoxChange(tenant, id, { at }) {
    const r = await getFor(tenant, id);
    const seen = new Date(at);
    const same = r.boxChange?.at?.getTime() === seen.getTime();
    if (same && r.boxChange.status === 'confirmado') return toDto(r); // tocó dos veces
    if (!awaitsAnswer(r)) throw badRequest('Ese turno no tiene un cambio de consultorio para confirmar.');
    if (isPast(r.date, r.start, availabilityService.now())) throw badRequest('Ese turno ya empezó.');
    const saved = same && (await reservationDao.confirmBoxChange(r._id, seen, clock()));
    if (!saved) throw conflict('El turno volvió a cambiar. Revisalo antes de confirmar.');
    await notifier.notifyAdmins(...cambioDeBoxConfirmado(r.tenant, saved));
    return toDto(saved);
  }

  return {
    book,
    adminBook,
    reschedule,
    confirmBoxChange,
    boxPrices,
    machineHours,
    mine,
    list,
    getFor,
    toDto,
    lastBookableDate,
  };
}
