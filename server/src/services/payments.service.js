import { randomUUID } from 'node:crypto';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { checkoutDao } from '../DAO/mongo/checkout-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { isSlotFree, quote } from '../utils/agenda.util.js';
import { isActive } from '../utils/reservation.util.js';
import { money } from '../utils/money.util.js';
import { fmtDateShort, range } from '../utils/time.util.js';
import { badRequest, conflict, forbidden, notFound } from '../handlers/errors/custom-error.js';
import * as T from '../utils/mail-templates.util.js';

/** Cuánto hacia atrás se revisan los cobros abiertos cuando el aviso de MP no llegó. */
const SYNC_WINDOW_MS = 2 * 60 * 60 * 1000;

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
    conflict('Se venció el tiempo para pagar y el turno se liberó. Reservalo de nuevo.');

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
    return linkCheckout(mp, checkout, tenant, {
      title: itemTitle(rs, kind),
      holdUntil: kind === 'reserva' ? rs[0].holdUntil : null,
    });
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
        ...(holdUntil && { expires: true, expiration_date_to: new Date(holdUntil).toISOString() }),
        statement_descriptor: 'CONSULTORIO ONZARI',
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
    if (r.status !== 'pendiente_pago') throw conflict('Esta reserva ya no está esperando el pago.');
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
    const updated = await reservationDao.settleBalance(r._id, r.paid, r.total, {
      kind: 'saldo',
      method: 'efectivo',
      amount,
      status: 'aprobado',
      at: clock(),
    });
    if (!updated) throw conflict('La reserva cambió mientras registrabas el pago. Revisala de nuevo.');
    await notifier.notify(r.tenant, ...T.saldoRegistrado(r.tenant, r, amount));
    return { reservation: bookingsService.toDto(updated) };
  }

  /**
   * Aplica un pago informado por Mercado Pago (o simulado). Idempotente: si el checkout ya se
   * procesó, no hace nada. Solo los pagos aprobados mueven reservas.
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
    const claimed = await checkoutDao.claim(checkout._id, payment.id);
    if (!claimed) {
      // Ya se había procesado. Si es OTRO pago aprobado para lo mismo (pagó dos veces), se devuelve entero.
      const fresh = await checkoutDao.findById(checkout._id);
      if (fresh?.mpPaymentId && fresh.mpPaymentId !== String(payment.id)) {
        await refundsService?.surplus({
          payment,
          tenantId: checkout.tenant,
          mpAccount: checkout.mpAccount,
          why: 'ese turno ya estaba pagado',
        });
      }
      return fresh ?? checkout;
    }

    const tenant = await userDao.findById(checkout.tenant);
    const paidAmount = Number(payment.transaction_amount);
    if (paidAmount + 0.001 < checkout.amount || (payment.currency_id && payment.currency_id !== 'ARS')) {
      await checkoutDao.setStatus(checkout._id, 'monto_incorrecto');
      logger.error(
        { paymentId: payment.id, amount: paidAmount, expected: checkout.amount },
        'Monto de MP incorrecto',
      );
      const why = `no coincide con lo que tenía que pagar (${money(checkout.amount)})`;
      await refundsService?.surplus({
        payment,
        tenantId: checkout.tenant,
        mpAccount: checkout.mpAccount,
        why,
      });
      await notifier.notifyAdmins(...T.pagoSinTurnoParaAdmin(tenant, paidAmount, payment.id, why));
      return checkoutDao.findById(checkout._id);
    }

    const rs = await reservationDao.findByIds(checkout.reservations);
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
      if (!(await reservationDao.payBalance(r._id, paymentEntry('saldo')))) {
        // Mientras pagaba, la administradora lo registró en efectivo, lo pagó con otro link o se canceló: se devuelve.
        await checkoutDao.setStatus(checkout._id, 'saldo_de_mas');
        const now = await reservationDao.findById(r._id);
        const why =
          now?.status !== 'confirmada'
            ? 'esa reserva ya estaba cancelada'
            : now.paid < now.total
              ? 'el precio de ese turno cambió mientras se pagaba y ahora el saldo es otro'
              : 'el saldo de ese turno ya estaba pagado';
        await refundsService?.surplus({
          payment,
          tenantId: checkout.tenant,
          mpAccount: checkout.mpAccount,
          why,
        });
        await notifier.notifyAdmins(...T.saldoDeMasParaAdmin(tenant, r, checkout.amountEach, why));
        return checkoutDao.findById(checkout._id);
      }
      await notifier.notify(tenant, ...T.saldoRegistrado(tenant, r, checkout.amountEach));
      await notifier.notifyAdmins(...T.saldoPagadoParaAdmin(tenant, r, checkout.amountEach));
      return checkoutDao.findById(checkout._id);
    }

    if (checkout.kind === 'maquina') {
      const { rental, amount } = checkout;
      const r = await machinesService.attach(checkout, paymentEntry('maquina'));
      if (!r) {
        // Llegó tarde y la tomó otra, o el turno se canceló o cambió mientras pagaba: se devuelve entero, solo.
        await checkoutDao.setStatus(checkout._id, 'sin_maquina');
        await refundsService?.surplus({
          payment,
          tenantId: checkout.tenant,
          mpAccount: checkout.mpAccount,
          why: 'llegó cuando el equipo ya no se podía sumar a tu turno',
        });
        await notifier.notifyAdmins(...T.maquinaSinLugarParaAdmin(tenant, rental, amount));
        return checkoutDao.findById(checkout._id);
      }
      await notifier.notify(tenant, ...T.maquinaAlquilada(tenant, r, rental, amount));
      await notifier.notifyAdmins(...T.maquinaAlquiladaParaAdmin(tenant, r, rental, amount));
      return checkoutDao.findById(checkout._id);
    }

    // Seña o total: confirma si el turno sigue siendo suyo (retención vigente, o vencida pero todavía libre).
    const confirmed = await availabilityDao.withBoxDayLocks(
      rs.map((r) => ({ boxId: r.box._id, date: r.date })),
      async (session) => {
        const fresh = await reservationDao.findByIds(checkout.reservations, session);
        const settings = await settingsService.get();
        for (const r of fresh) {
          if (r.status !== 'pendiente_pago') return false;
          if (!isActive(r, clock())) {
            const input = await availabilityService.dayInput(r.box._id, r.date, { session, settings });
            if (!isSlotFree(input, r.start, r.end)) return false;
          }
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
      const now = await reservationDao.findByIds(checkout.reservations);
      const why = now.every((r) => r.status === 'confirmada')
        ? 'ese turno ya estaba pagado'
        : now.some((r) => r.status === 'cancelada')
          ? 'esa reserva ya estaba cancelada'
          : 'llegó cuando el turno ya no estaba disponible';
      await refundsService?.surplus({
        payment,
        tenantId: checkout.tenant,
        mpAccount: checkout.mpAccount,
        why,
      });
      await notifier.notifyAdmins(...T.pagoSinTurnoParaAdmin(tenant, checkout.amount, payment.id, why));
      return checkoutDao.findById(checkout._id);
    }
    const done = await reservationDao.findByIds(checkout.reservations);
    await notifier.notify(tenant, ...T.reservaConfirmadaMP(tenant, done, checkout.amountEach));
    await notifier.notifyAdmins(...T.nuevaReservaParaAdmin(tenant, done, checkout.amountEach));
    return checkoutDao.findById(checkout._id);
  }

  /** Aviso (webhook) de Mercado Pago: se consulta el pago en MP, nunca se confía en el cuerpo. */
  async function handleNotification(paymentId) {
    const mp = await mpGateway.client().catch(() => null);
    if (!mp) return;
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
    let checkout = await checkoutFor(viewer, id);
    const mp =
      sync && checkout.provider === 'mercadopago' ? await mpGateway.client().catch(() => null) : null;
    if (mp && checkout.status === 'abierto') {
      const payments = await mp.searchPayments(String(checkout._id));
      const pick = payments.find((p) => p.status === 'approved') ?? payments.at(-1);
      if (pick) checkout = (await applyPayment(await mp.getPayment(pick.id))) ?? checkout;
    }
    return { checkout, reservations: toDtos(await reservationDao.findByIds(checkout.reservations)) };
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

  return {
    assertCanCharge,
    checkoutForBooking,
    checkoutForMachine,
    syncOpenCheckouts,
    balance,
    applyPayment,
    handleNotification,
    checkoutStatus,
    simulate,
  };
}
