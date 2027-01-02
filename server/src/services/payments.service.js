import { randomUUID } from 'node:crypto';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { checkoutDao } from '../DAO/mongo/checkout-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { catalogDao, refundDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { isSlotFree, quote } from '../utils/agenda.util.js';
import { isActive } from '../utils/reservation.util.js';
import { money } from '../utils/money.util.js';
import { fmtDateShort, localNow, minToStr, range } from '../utils/time.util.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../handlers/errors/custom-error.js';
import * as T from '../utils/mail-templates.util.js';

/** Cuánto hacia atrás se revisan los cobros abiertos cuando el aviso de MP no llegó. */
const SYNC_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Un pago que se tomó hace más de esto y no se terminó de aplicar quedó a medias: el servidor se cortó. */
const SETTLE_MS = 2 * 60 * 1000;
/** Los que se cortaron antes de que se anotara cuándo se tomaban se buscan entre los cobros de la última semana. */
const UNMARKED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** ¿Ese pago ya está anotado en la reserva? */
const hasPayment = (r, paymentId) => r.payments.some((p) => p.mpPaymentId === String(paymentId));

const alreadyPaid = (many) => (many ? 'esos turnos ya estaban pagados' : 'ese turno ya estaba pagado');
const USED_LINK = 'ese link de pago ya se había usado';
/** Por qué no se registró ningún saldo de los que le pagaron juntos: qué pasó con ese turno mientras ella miraba la lista. */
function whyNotRegistered(r) {
  const day = fmtDateShort(r.date).toLowerCase();
  if (r.status !== 'confirmada') return `el turno del ${day} se canceló`;
  if (r.paid >= r.total) return `el saldo del ${day} ya está pagado`;
  return `el saldo del ${day} ahora es de ${money(r.total - r.paid)}`;
}
/** Por qué un pago no pudo confirmar esas reservas, como están ahora. */
function whyNotConfirmed(rs) {
  const many = rs.length > 1;
  if (rs.every((r) => r.status === 'confirmada')) return alreadyPaid(many);
  const cancelled = rs.filter((r) => r.status === 'cancelada').length;
  if (cancelled && cancelled < rs.length) return 'uno de esos turnos ya estaba cancelado';
  if (cancelled) return many ? 'esas reservas ya estaban canceladas' : 'esa reserva ya estaba cancelada';
  return `llegó cuando ${many ? 'alguno de esos turnos' : 'el turno'} ya no estaba disponible`;
}

export function createPaymentsService({
  env,
  logger,
  settingsService,
  availabilityService,
  machinesService,
  bookingsService,
  notifier,
  refundsService,
  mpGateway, // mp-account.service: client() da el cliente de cobros de la cuenta del consultorio, o null (simulado)
  clock,
}) {
  const toDtos = (list) => list.map(bookingsService.toDto);
  const today = () => localNow(clock()).date;
  // Lo que se cobra ahora: el total, o la seña que se informó al reservar.
  const amountFor = (settings, r) =>
    r.payType === 'total' ? r.total : (r.deposit ?? quote(settings, r.start, r.end).deposit);

  /** La reserva y las que se hicieron con ella (semanas o días sumados) que siguen en el mismo estado. */
  async function withGroup(r, status) {
    if (!r.groupId) return [r];
    return reservationDao.findGroup(r.groupId, status);
  }

  function assertOwner(viewer, r) {
    if (String(r.tenant._id ?? r.tenant) !== String(viewer._id)) throw forbidden('Esa reserva no es tuya.');
  }

  const expiredError = () =>
    new AppError(
      409,
      'HOLD_EXPIRED',
      'Se venció el tiempo para pagar y el turno se liberó. Reservalo de nuevo.',
    );

  /* ---------- Mercado Pago ---------- */

  function itemTitle(rs, kind) {
    const r = rs[0];
    const what = kind === 'saldo' ? 'Saldo' : r.payType === 'total' ? 'Alquiler' : 'Seña';
    const when = rs.length > 1 ? `${rs.length} turnos desde ${fmtDateShort(r.date)}` : fmtDateShort(r.date);
    return `${what} · ${r.box.name} · ${when} · ${range(r.start, r.end)}`;
  }

  /** Los datos de un cobro nuevo (mp: el cliente de cobros, o null si son simulados). */
  const checkoutData = (mp, tenant, rs, kind, amountEach) => ({
    tenant: tenant._id,
    reservations: rs.map((r) => r._id),
    kind,
    amount: amountEach * rs.length,
    amountEach,
    provider: mp ? 'mercadopago' : 'simulado',
    ...(mp?.accountId && { mpAccount: mp.accountId }),
  });

  async function openCheckout(tenant, rs, kind, amountEach) {
    const mp = await mpGateway.client();
    const checkout = await checkoutDao.create(checkoutData(mp, tenant, rs, kind, amountEach));
    const holdUntil = kind === 'reserva' ? rs[0].holdUntil : null;
    try {
      return await linkCheckout(mp, checkout, tenant, { title: itemTitle(rs, kind), holdUntil });
    } catch (err) {
      logger.error({ err }, 'No se pudo crear el link de Mercado Pago');
      if (!holdUntil) throw conflict('No pudimos abrir Mercado Pago. Probá de nuevo en un rato.');
      const until = minToStr(localNow(holdUntil).min);
      throw conflict(
        `No pudimos abrir Mercado Pago. ${rs.length > 1 ? 'Tus turnos están guardados' : 'Tu turno está guardado'} hasta las ${until}: probá de nuevo.`,
      );
    }
  }

  /** Pide el link de pago de un cobro y lo guarda. holdUntil: hasta cuándo se puede pagar. */
  async function linkCheckout(mp, checkout, tenant, { title, holdUntil }) {
    let link;
    if (!mp) {
      link = { url: `${env.CLIENT_URL}/pago/simulado?checkout=${checkout._id}` };
    } else {
      const backUrl = `${env.CLIENT_URL}/pago/resultado?checkout=${checkout._id}`;
      const pref = await mp.createPreference({
        items: [
          {
            id: String(checkout._id),
            title,
            quantity: 1,
            unit_price: checkout.amount,
            currency_id: 'ARS',
          },
        ],
        payer: { email: tenant.email, name: tenant.name },
        external_reference: String(checkout._id),
        back_urls: { success: backUrl, failure: backUrl, pending: backUrl },
        // MP no acepta la vuelta automática a una dirección local (http://localhost): ahí el inquilino
        // vuelve con el botón "Volver al sitio" de Mercado Pago.
        ...(backUrl.startsWith('https://') && { auto_return: 'approved' }),
        ...(env.PUBLIC_API_URL && { notification_url: `${env.PUBLIC_API_URL}/api/payments/mp/webhook` }),
        ...(holdUntil && {
          expires: true,
          expiration_date_to: new Date(holdUntil).toISOString(),
          // Se guarda unos minutos: lo que se paga en efectivo (Rapipago, Pago Fácil) tarda horas en acreditarse y
          // llegaría siempre tarde. Un saldo, que no tiene apuro, se puede pagar así.
          payment_methods: { excluded_payment_types: [{ id: 'ticket' }] },
        }),
        statement_descriptor: 'PUNTO ALMAGRO', // cómo figura en el resumen de la tarjeta: entran hasta 13 letras
      });
      link = { url: pref.init_point, mpPreferenceId: pref.id };
    }
    await checkoutDao.setLink(checkout._id, link);
    return { id: String(checkout._id), url: link.url, provider: checkout.provider, amount: checkout.amount };
  }

  /** Link de pago para una reserva por Mercado Pago (y su serie) que todavía no se pagó. */
  async function checkoutForBooking(viewer, id) {
    const r = await bookingsService.getFor(viewer, id);
    assertOwner(viewer, r);
    if (r.status === 'vencida') throw expiredError();
    if (r.status !== 'pendiente_pago')
      throw conflict(
        r.status === 'confirmada' ? 'Ese turno ya está confirmado.' : 'Esa reserva ya está cancelada.',
      );
    const group = await withGroup(r, 'pendiente_pago');
    if (group.some((x) => !isActive(x, clock()))) throw expiredError();
    const settings = await settingsService.get();
    return openCheckout(r.tenant, group, 'reserva', amountFor(settings, r));
  }

  /** Alquilar una máquina por horas en un turno confirmado: se la guarda y devuelve el link de pago. */
  async function checkoutForMachine(viewer, id, input) {
    const r = await bookingsService.getFor(viewer, id);
    assertOwner(viewer, r);
    const mp = await mpGateway.client();
    const checkout = await machinesService.hold(r, input, (rental, session) =>
      checkoutDao.create({ ...checkoutData(mp, r.tenant, [r], 'maquina', rental.amount), rental }, session),
    );
    const { name, date, start, end, holdUntil } = checkout.rental;
    try {
      const title = `${name} · ${fmtDateShort(date)} · ${range(start, end)}`;
      return await linkCheckout(mp, checkout, r.tenant, { title, holdUntil });
    } catch (err) {
      logger.error({ err }, 'No se pudo crear el link de Mercado Pago de un equipo');
      await machinesService.release(r); // sin link no la puede pagar: que no quede tomada
      throw conflict('No pudimos abrir Mercado Pago. Probá de nuevo en un rato.');
    }
  }

  /** El pago de un saldo que cobró la administradora en persona. */
  const cashPayment = (amount, at) => ({
    kind: 'saldo',
    method: 'efectivo',
    amount,
    status: 'aprobado',
    at,
  });

  /**
   * Saldo de una reserva confirmada. El inquilino lo paga por Mercado Pago (devuelve el link);
   * la administradora registra el que le pagaron en persona (efectivo). También el de un turno que
   * ya pasó: la deuda sigue, y con tope de saldos no la deja reservar hasta que la pague.
   */
  async function balance(viewer, id) {
    const r = await bookingsService.getFor(viewer, id);
    const amount = r.total - r.paid;
    if (r.status !== 'confirmada' || amount <= 0) throw badRequest('Esta reserva no tiene saldo pendiente.');
    if (viewer.role !== 'admin') {
      assertOwner(viewer, r);
      return { checkout: await openCheckout(r.tenant, [r], 'saldo', amount) };
    }
    const updated = await reservationDao.settleBalance(r._id, r.paid, r.total, cashPayment(amount, clock()));
    if (!updated) throw conflict('La reserva cambió mientras registrabas el pago. Revisala de nuevo.');
    await notifier.notify(r.tenant, ...T.saldoRegistrado(r.tenant, r, amount, { today: today() }));
    return { reservation: bookingsService.toDto(updated) };
  }

  /**
   * Los saldos de varios turnos que una profesional le pagó juntos en persona. shown: los que marcó la administradora y
   * cuánto se le mostró que se debía de cada uno ({ id, amount }). Se registran todos o ninguno: si alguno ya no debe eso
   * (lo pagó por Mercado Pago, se registró desde otra pestaña, se canceló o cambió de precio), no anota nada y dice cuál. Si
   * entra un pago en el mismo instante, la transacción se repite y lo ve. Sale un solo mail; mailed dice si salió.
   */
  async function registerBalances(shown) {
    const amounts = new Map(shown.map((x) => [x.id.toLowerCase(), x.amount]));
    const many = amounts.size > 1;
    const owed = (r) => r.total - r.paid;
    const at = clock(); // la misma hora en todos: fue un solo pago, y así va en el historial (ledger.service.js)
    const { rs, saved } = await reservationDao.inTransaction(async (session) => {
      const list = await reservationDao.findByIds([...amounts.keys()], session);
      if (list.length < amounts.size) throw notFound('No encontramos alguno de esos turnos.');
      if (new Set(list.map((r) => String(r.tenant))).size > 1)
        throw badRequest('Registrá juntos solo los turnos de una misma persona.');
      if (list.every((r) => r.status === 'confirmada' && owed(r) <= 0))
        throw conflict(
          `${many ? 'Esos saldos ya están pagados' : 'Ese saldo ya está pagado'}: no se registró nada más.`,
        );
      const other = list.find((r) => r.status !== 'confirmada' || owed(r) !== amounts.get(String(r._id)));
      if (other)
        throw conflict(
          `No se registró ${many ? 'ninguno' : 'el pago'}: ${whyNotRegistered(other)}. Volvé y revisá la lista.`,
        );
      const done = [];
      for (const r of list) {
        const payment = cashPayment(owed(r), at);
        const updated = await reservationDao.settleBalance(r._id, r.paid, r.total, payment, session);
        if (!updated) throw conflict('Algo cambió mientras registrabas el pago. Volvé y revisá la lista.');
        done.push(updated);
      }
      return { rs: list, saved: done };
    });
    const paid = rs.map((r) => ({ r, amount: owed(r) })); // rs: como estaban antes de registrarlos
    const tenant = await userDao.findById(rs[0].tenant);
    const sent = { today: today() };
    const mail = () =>
      many ? T.saldosRegistrados(tenant, paid, sent) : T.saldoRegistrado(tenant, rs[0], paid[0].amount, sent);
    const mailed = tenant && (await notifier.notify(tenant, ...mail()));
    return { reservations: toDtos(saved), mailed: Boolean(mailed) };
  }

  /** Ese pago no correspondía: vuelve entero, solo. why: por qué, para contárselo a las dos. */
  const giveBack = (checkout, payment, why) =>
    refundsService?.surplus({ payment, tenantId: checkout.tenant, mpAccount: checkout.mpAccount, why });

  /**
   * Otro pago con un link que ya se usó: pagó dos veces, o el primero no había servido (llegó de a partes, o cuando ya no
   * se podía). En ese caso lo que quería pagar puede seguir sin pagar: no se le dice que ya está, y se entera también la
   * administradora.
   */
  async function giveBackAgain(checkout, payment) {
    const { status, takenAt, settledAt } = checkout;
    if (status === 'aprobado' && (settledAt || !takenAt))
      return giveBack(checkout, payment, alreadyPaid(checkout.reservations.length > 1));
    const why = `${USED_LINK}; si te falta pagar, hacelo desde Mis reservas`;
    if (!(await giveBack(checkout, payment, why))) return null; // ya estaba anotado
    const tenant = await userDao.findById(checkout.tenant);
    const rs = await reservationDao.findByIds(checkout.reservations);
    const amount = Number(payment.transaction_amount);
    return notifier.notifyAdmins(...T.pagoSinTurnoParaAdmin(tenant, amount, payment.id, USED_LINK, rs));
  }

  /**
   * Aplica un pago informado por Mercado Pago (o simulado). Idempotente: si el checkout ya se
   * procesó, no hace nada. Solo los pagos aprobados mueven reservas. Son dos partes: tomar el cobro y
   * aplicarlo (settle).
   */
  async function applyPayment(payment) {
    const ref = String(payment.external_reference ?? '');
    if (!/^[a-f\d]{24}$/i.test(ref)) {
      logger.warn({ paymentId: payment.id, ref }, 'Pago de MP sin referencia conocida');
      return null;
    }
    const checkout = await checkoutDao.findById(ref);
    if (!checkout) return null;
    if (payment.status !== 'approved') {
      await checkoutDao.setLastPaymentStatus(checkout._id, payment.status);
      return checkoutDao.findById(checkout._id);
    }
    // Si dos avisos llegan juntos, uno solo procesa el pago.
    const claimed = await checkoutDao.claim(checkout._id, payment.id, clock());
    if (claimed) return settle(claimed, payment);
    // Ya se había procesado. Si es OTRO pago aprobado con el mismo link, se devuelve entero.
    const fresh = await checkoutDao.findById(checkout._id);
    if (fresh?.mpPaymentId && fresh.mpPaymentId !== String(payment.id)) await giveBackAgain(fresh, payment);
    return fresh ?? checkout;
  }

  /** Se venció el plazo, pero el turno y los equipos que tenía siguen libres: el pago que llegó tarde lo confirma igual. */
  async function isStillFree(r, session, settings) {
    const ids = r.machines.map((m) => m.machine);
    if (!(await boxDao.findById(r.box._id))?.active) return false;
    const input = await availabilityService.dayInput(r.box._id, r.date, { session, settings });
    if (!isSlotFree(input, r.start, r.end)) return false;
    if (!ids.length) return true;
    if ((await catalogDao.findMachines(ids)).length < ids.length) return false; // dejó de alquilarse
    return !(await machinesService.findTaken(r.machines, r, { session, settings }));
  }

  /**
   * La segunda parte: lo pagado pasa a la reserva (o al saldo, o al equipo) o, si ya no se puede, vuelve. Si el servidor
   * se corta en el medio, finishPayments la repite: por eso se fija si ese pago ya estaba anotado antes de sumarlo.
   */
  async function settle(checkout, payment) {
    const done = (status) => checkoutDao.settle(checkout._id, clock(), status);
    const tenant = await userDao.findById(checkout.tenant);
    const rs = await reservationDao.findByIds(checkout.reservations);
    const paidAmount = Number(payment.transaction_amount);
    if (paidAmount + 0.001 < checkout.amount || (payment.currency_id && payment.currency_id !== 'ARS')) {
      await checkoutDao.setStatus(checkout._id, 'monto_incorrecto');
      logger.error(
        { paymentId: payment.id, amount: paidAmount, expected: checkout.amount },
        'Monto de MP incorrecto',
      );
      const why = `no coincide con lo que tenía que pagar (${money(checkout.amount)})`;
      await giveBack(checkout, payment, why);
      await notifier.notifyAdmins(...T.pagoSinTurnoParaAdmin(tenant, paidAmount, payment.id, why, rs));
      return done();
    }

    const paymentEntry = (kind) => ({
      kind,
      method: 'mp',
      amount: checkout.amountEach,
      status: 'aprobado',
      mpPaymentId: String(payment.id),
      mpAccount: checkout.mpAccount,
      at: clock(),
    });

    if (checkout.kind === 'saldo') {
      const [r] = rs;
      const now =
        (await reservationDao.payBalance(r._id, paymentEntry('saldo'))) ??
        (await reservationDao.findById(r._id));
      if (!hasPayment(now, payment.id)) {
        // Mientras pagaba, la administradora lo registró en efectivo, lo pagó con otro link o se canceló: se devuelve.
        await checkoutDao.setStatus(checkout._id, 'saldo_de_mas');
        const why =
          now.status !== 'confirmada'
            ? now.late
              ? 'ese turno se había anotado por error'
              : 'esa reserva ya estaba cancelada'
            : now.paid < now.total
              ? 'el precio de ese turno cambió mientras se pagaba y ahora el saldo es otro'
              : 'el saldo de ese turno ya estaba pagado';
        await giveBack(checkout, payment, why);
        await notifier.notifyAdmins(...T.saldoDeMasParaAdmin(tenant, r, checkout.amountEach, why));
        return done();
      }
      const left = now.total - now.paid; // si mientras pagaba el turno pasó a salir más, le falta la diferencia
      const sent = { today: today() };
      await notifier.notify(tenant, ...T.saldoRegistrado(tenant, r, checkout.amountEach, { left, ...sent }));
      await notifier.notifyAdmins(...T.saldoPagadoParaAdmin(tenant, r, checkout.amountEach, sent));
      return done('aprobado');
    }

    if (checkout.kind === 'maquina') {
      const { rental, amount } = checkout;
      const r = await machinesService.attach(checkout, paymentEntry('maquina'));
      if (!r) {
        // Llegó tarde y la tomó otra, o el turno se canceló o cambió mientras pagaba: se devuelve entero, solo.
        await checkoutDao.setStatus(checkout._id, 'sin_maquina');
        await giveBack(checkout, payment, 'llegó cuando el equipo ya no se podía sumar a tu turno');
        await notifier.notifyAdmins(...T.maquinaSinLugarParaAdmin(tenant, rental, amount));
        return done();
      }
      await notifier.notify(tenant, ...T.maquinaAlquilada(tenant, r, rental, amount));
      await notifier.notifyAdmins(...T.maquinaAlquiladaParaAdmin(tenant, r, rental, amount));
      return done('aprobado');
    }

    // Seña o total: confirma si el turno sigue siendo suyo (retención vigente, o vencida pero todavía libre).
    const confirmed = await availabilityDao.withBoxDayLocks(
      rs.flatMap((r) => [
        { boxId: r.box._id, date: r.date },
        ...r.machines.map((m) => ({ boxId: m.machine, date: r.date })), // como al reservar: no pueden estar en dos
      ]),
      async (session) => {
        const fresh = await reservationDao.findByIds(checkout.reservations, session);
        if (fresh.every((r) => hasPayment(r, payment.id))) return true;
        const settings = await settingsService.get();
        for (const r of fresh) {
          if (!['pendiente_pago', 'vencida'].includes(r.status)) return false;
          if (!isActive(r, clock()) && !(await isStillFree(r, session, settings))) return false;
        }
        await reservationDao.confirmPaid(
          checkout.reservations,
          checkout.amountEach,
          paymentEntry(fresh[0].payType),
          session,
        );
        return true;
      },
    );

    if (!confirmed) {
      await checkoutDao.setStatus(checkout._id, 'sin_turno');
      // Llegó tarde y el turno ya no estaba, se canceló mientras pagaba o lo pagó con otro link: se devuelve entero, solo.
      const why = whyNotConfirmed(await reservationDao.findByIds(checkout.reservations));
      await giveBack(checkout, payment, why);
      await notifier.notifyAdmins(...T.pagoSinTurnoParaAdmin(tenant, checkout.amount, payment.id, why, rs));
      return done();
    }
    const paid = await reservationDao.findByIds(checkout.reservations);
    await notifier.notify(tenant, ...T.reservaConfirmadaMP(tenant, paid, checkout.amountEach));
    await notifier.notifyAdmins(...T.nuevaReservaParaAdmin(tenant, paid, checkout.amountEach));
    return done('aprobado');
  }

  /** El pago con el que se tomó un cobro, como está ahora en Mercado Pago. */
  async function paymentOf({ mpPaymentId, amount }) {
    if (mpPaymentId.startsWith('sim-'))
      return { id: mpPaymentId, status: 'approved', transaction_amount: amount };
    return (await mpGateway.client()).getPayment(mpPaymentId);
  }

  /**
   * Pagos que quedaron a medias porque el servidor se cortó (por ejemplo, al publicar): se habían tomado y no se
   * terminaron de aplicar. La plata había entrado y el turno se vencía sin que nadie se enterara. Los completa o, si ya no
   * se puede, los devuelve. Devuelve cuántos.
   */
  async function finishPayments() {
    const now = clock().getTime();
    const list = await checkoutDao.findUnsettled(
      new Date(now - SETTLE_MS),
      new Date(now - UNMARKED_WINDOW_MS),
    );
    let count = 0;
    for (const c of list) {
      try {
        const rs = await reservationDao.findByIds(c.reservations);
        // No le falta nada: es de antes de que se marcara al terminar, o ya está anotado que se devuelve.
        const complete = !rs.length || (!c.takenAt && rs.every((r) => hasPayment(r, c.mpPaymentId)));
        if (complete || (await refundDao.existsSurplus(c.mpPaymentId))) {
          await checkoutDao.settle(c._id, clock());
          continue;
        }
        const payment = await paymentOf(c);
        const taken = await checkoutDao.takeAgain(c, clock());
        if (!taken) continue; // lo tomó otro
        // Si en el medio se devolvió desde Mercado Pago, no hay nada que aplicar.
        if (payment.status === 'approved') await settle(taken, payment);
        else await checkoutDao.settle(c._id, clock(), 'sin_turno');
        count++;
      } catch (err) {
        logger.error({ err, checkout: String(c._id) }, 'No se pudo terminar de aplicar un pago');
      }
    }
    if (count) logger.warn({ count }, 'Pagos que habían quedado a medias');
    return count;
  }

  /**
   * Aviso (webhook) de Mercado Pago: se consulta el pago en MP, nunca se confía en el cuerpo. Con la cuenta caída o sin
   * conectar da error, así Mercado Pago vuelve a avisar: si no, ese pago se perdía.
   */
  async function handleNotification(paymentId) {
    const mp = await mpGateway.client();
    if (!mp) return; // pagos simulados
    await applyPayment(await mp.getPayment(paymentId));
  }

  async function checkoutFor(viewer, id) {
    const checkout = await checkoutDao.findById(id);
    if (!checkout) throw notFound('No encontramos ese pago.');
    if (viewer.role !== 'admin' && String(checkout.tenant) !== String(viewer._id)) {
      throw forbidden('Ese pago no es tuyo.');
    }
    return checkout;
  }

  /** Estado de un pago para la pantalla de vuelta de MP. Con sync, consulta MP por si el aviso no llegó. */
  async function checkoutStatus(viewer, id, { sync = false } = {}) {
    const checkout = await checkoutFor(viewer, id);
    const mp =
      sync && checkout.provider === 'mercadopago' ? await mpGateway.client().catch(() => null) : null;
    if (mp && checkout.status === 'abierto') {
      try {
        const payments = await mp.searchPayments(String(checkout._id));
        const pick = payments.find((p) => p.status === 'approved') ?? payments.at(-1);
        if (pick) await applyPayment(await mp.getPayment(pick.id));
      } catch (err) {
        // Mercado Pago no contestó: se sigue esperando, y la página vuelve a preguntar.
        logger.warn({ err, checkout: id }, 'No se pudo consultar un pago al volver de Mercado Pago');
      }
    }
    // El cobro se vuelve a leer después que las reservas: si se acredita justo ahí, no parece que se pagó con otro link.
    const reservations = await reservationDao.findByIds(checkout.reservations);
    return { checkout: await checkoutDao.findById(checkout._id), reservations: toDtos(reservations) };
  }

  /**
   * Respaldo del aviso de Mercado Pago: le pregunta a MP por los cobros abiertos de las últimas horas
   * y aplica los que ya se aprobaron. Así la reserva se confirma aunque el aviso no llegue (en local
   * nunca llega) y el inquilino cierre la pestaña sin volver al sitio. Devuelve cuántos aplicó.
   */
  async function syncOpenCheckouts() {
    const open = await checkoutDao.findOpenMp(new Date(clock().getTime() - SYNC_WINDOW_MS));
    if (!open.length) return 0;
    const mp = await mpGateway.client().catch(() => null);
    if (!mp) return 0;
    let count = 0;
    for (const c of open) {
      try {
        const approved = (await mp.searchPayments(String(c._id))).find((p) => p.status === 'approved');
        if (!approved) continue;
        const done = await applyPayment(await mp.getPayment(approved.id));
        if (done && done.status !== 'abierto') count++;
      } catch (err) {
        logger.warn({ err, checkout: String(c._id) }, 'No se pudo consultar un pago en Mercado Pago');
      }
    }
    if (count) logger.info({ count }, 'Pagos de Mercado Pago confirmados sin aviso');
    return count;
  }

  /** Solo sin Mercado Pago configurado y fuera de producción: simula que MP aprobó o rechazó. */
  async function simulate(viewer, id, approve) {
    if (env.isProd) throw notFound();
    const checkout = await checkoutFor(viewer, id);
    if (checkout.provider !== 'simulado') throw notFound();
    await applyPayment({
      id: `sim-${randomUUID().slice(0, 8)}`,
      status: approve ? 'approved' : 'rejected',
      transaction_amount: checkout.amount,
      currency_id: 'ARS',
      external_reference: String(checkout._id),
    });
    return checkoutStatus(viewer, id);
  }

  /** Antes de reservar por Mercado Pago: corta si el consultorio no puede cobrar (cuenta caída, sin configurar). */
  async function assertCanCharge() {
    await mpGateway.client();
  }

  /** Lo mismo, para decirlo antes de que alguien elija un turno. Si no se pudo averiguar, no se dice que no. */
  const canCharge = () =>
    mpGateway.client().then(
      () => true,
      (err) => err?.code !== 'MP_SIN_CUENTA',
    );

  return {
    assertCanCharge,
    canCharge,
    checkoutForBooking,
    checkoutForMachine,
    syncOpenCheckouts,
    finishPayments,
    balance,
    registerBalances,
    applyPayment,
    handleNotification,
    checkoutStatus,
    simulate,
  };
}
