import { randomUUID } from 'node:crypto';
import { refundDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';
import * as T from '../utils/mail-templates.util.js';

const MIN = 60 * 1000;
const LOCK_MS = 90 * 1000; // una vuelta por vez: si se corta, a los 90 segundos la toma otra
const WEEK_MS = 7 * 24 * 60 * MIN;
const REASON_TEXT = {
  cancelacion: 'por la reserva cancelada',
  sobrante: 'un pago que no correspondía',
  cambio_box: 'la diferencia por el cambio de consultorio',
  maquina: 'el equipo que se quitó del turno',
};
const isSimulated = (paymentId) => String(paymentId ?? '').startsWith('sim-');

/** Por qué no salió, para la administradora: los textos de Mercado Pago vienen en inglés, y el de la cuenta es para quien reserva. */
function whyFailed(err) {
  if (err?.code === 'MP_SIN_CUENTA')
    return 'tu Mercado Pago no está conectado. Conectalo en Ajustes y la devolución sale sola';
  const said = String(err?.message ?? err?.cause?.[0]?.description ?? 'Mercado Pago no respondió').slice(
    0,
    200,
  );
  if (/insufficient|not enough|balance/i.test(said)) return 'no hay saldo suficiente en tu Mercado Pago';
  return said.replace(/\.+$/, '');
}

/**
 * Devoluciones. Las de lo pagado por Mercado Pago las hace el sistema con la API de Mercado Pago,
 * con la misma cuenta con la que se cobró y una clave fija por devolución (repetirla no devuelve dos
 * veces). Si Mercado Pago no puede (por ejemplo, la cuenta no tiene saldo), se reintenta a los 10
 * minutos las primeras veces y después cada 6 horas, y se avisa a la administración. Lo pagado por
 * efectivo (lo registró la administradora) queda para que ella lo devuelva y lo marque.
 */
export function createRefundsService({ logger, notifier, clock, mpGateway }) {
  /**
   * Anota las devoluciones de una reserva: primero contra los pagos de Mercado Pago (del más nuevo al
   * más viejo, sin pasarse de lo cobrado en cada uno) y el resto, a mano. paymentId: el que va antes que los demás.
   */
  async function plan(r, amount, reason, session = null, paymentId = null) {
    if (!(amount > 0)) return [];
    const already = await refundDao.findForReservation(r._id);
    const usedByPayment = new Map();
    for (const x of already) {
      // También las que fallaron: se van a reintentar contra ese mismo pago.
      if (x.mpPaymentId) {
        usedByPayment.set(x.mpPaymentId, (usedByPayment.get(x.mpPaymentId) ?? 0) + x.amount);
      }
    }
    const isFirst = (p) => Number(p.mpPaymentId === paymentId);
    const mpPayments = (r.payments ?? [])
      .filter((p) => p.method === 'mp' && p.status === 'aprobado' && p.mpPaymentId)
      .sort((a, b) => isFirst(b) - isFirst(a) || new Date(b.at) - new Date(a.at));
    const tenantId = r.tenant?._id ?? r.tenant;
    const list = [];
    let left = amount;
    for (const p of mpPayments) {
      if (left <= 0) break;
      const room = p.amount - (usedByPayment.get(p.mpPaymentId) ?? 0);
      const part = Math.min(left, room);
      if (part <= 0) continue;
      list.push({
        reservation: r._id,
        tenant: tenantId,
        amount: part,
        reason,
        method: 'mp',
        mpPaymentId: p.mpPaymentId,
        mpAccount: p.mpAccount ?? null,
        idempotencyKey: randomUUID(),
      });
      left -= part;
    }
    if (left > 0) {
      list.push({
        reservation: r._id,
        tenant: tenantId,
        amount: left,
        reason,
        method: 'manual',
        idempotencyKey: randomUUID(),
      });
    }
    return refundDao.createMany(list, session);
  }

  /** Intento inmediato de las de Mercado Pago (si falla, queda para el trabajo que reintenta). */
  async function processNow(refunds) {
    for (const x of refunds.filter((c) => c.method === 'mp')) await processOne(x._id).catch(() => {});
  }

  /** Lo que corresponde devolver por una cancelación. Queda anotado; processNow lo intenta en el momento. */
  const planForCancellation = (r, amount) => plan(r, amount, 'cancelacion');

  /** La diferencia, si la administradora lo pasó a un box más barato. Se anota en la misma transacción. */
  const planBoxChange = (r, amount, session) => plan(r, amount, 'cambio_box', session);

  /** Lo que pagó por una máquina que se quita del turno: vuelve por ese mismo pago. También en la transacción. */
  const planMachine = (r, machine, amount, session) =>
    plan(r, amount, 'maquina', session, machine.mpPaymentId);

  /**
   * El turno vuelve a su precio anterior: la diferencia que la administradora todavía no devolvió en mano ya
   * no se devuelve (hasta max). Lo que ya salió queda devuelto. Devuelve cuánto vuelve a contar como pagado.
   */
  async function undoBoxChange(reservationId, max, session) {
    let undone = 0;
    for (const x of await refundDao.findManualBoxChange(reservationId, session)) {
      if (undone + x.amount > max) continue;
      if (await refundDao.removePending(x._id, session)) undone += x.amount;
    }
    return undone;
  }

  /** Un pago que no correspondía (repetido, tardío con el turno tomado…): se devuelve entero. */
  async function surplus({ payment, tenantId, mpAccount, why }) {
    const paymentId = String(payment.id);
    if (await refundDao.existsSurplus(paymentId)) return null;
    let created;
    try {
      [created] = await refundDao.createMany([
        {
          tenant: tenantId,
          amount: Number(payment.transaction_amount),
          reason: 'sobrante',
          method: 'mp',
          mpPaymentId: paymentId,
          mpAccount: mpAccount ?? null,
          idempotencyKey: randomUUID(),
        },
      ]);
    } catch (err) {
      if (err?.code === 11000) return null; // dos avisos en el mismo instante: ya la anotó el otro
      throw err;
    }
    const tenant = await userDao.findById(tenantId);
    if (tenant) await notifier.notify(tenant, ...T.pagoSobrante(tenant, created.amount, why));
    await processOne(created._id).catch(() => {});
    return created;
  }

  /** Si todas las devoluciones de la cancelación salieron, la reserva queda marcada como devuelta. */
  async function closeReservationIfDone(reservationId) {
    if (!reservationId) return;
    if ((await refundDao.findOpenForReservation(reservationId)).length) return;
    await reservationDao.markRefunded(reservationId);
  }

  /** Hace una devolución automática ya tomada. */
  async function execute(refund) {
    const tenant = await userDao.findById(refund.tenant);
    try {
      let mpRefundId = null;
      if (!isSimulated(refund.mpPaymentId)) {
        const mp = await mpGateway.client();
        if (!mp) throw new Error('No hay una cuenta de Mercado Pago conectada');
        if (refund.mpAccount && mp.accountId && refund.mpAccount !== mp.accountId) {
          throw new Error(
            'El pago se cobró con otra cuenta de Mercado Pago: hacé la devolución desde esa cuenta',
          );
        }
        const res = await mp.refundPayment(refund.mpPaymentId, refund.amount, refund.idempotencyKey);
        if (['rejected', 'cancelled'].includes(res?.status)) throw new Error('Mercado Pago la rechazó');
        mpRefundId = res?.id ?? null;
      }
      const done = await refundDao.markDone(refund._id, { mpRefundId, doneAt: clock(), doneBy: 'sistema' });
      if (tenant)
        await notifier.notify(
          tenant,
          ...T.devolucionMpHecha(tenant, refund.amount, REASON_TEXT[refund.reason]),
        );
      await closeReservationIfDone(refund.reservation);
      return done;
    } catch (err) {
      const attempts = refund.attempts ?? 1;
      const wait = attempts <= 3 ? 10 * MIN : 6 * 60 * MIN;
      const lastError = whyFailed(err);
      logger.warn(
        { refundId: String(refund._id), attempts, lastError, err },
        'No se pudo hacer una devolución de Mercado Pago',
      );
      return refundDao.markFailed(refund._id, {
        lastError,
        nextAttemptAt: new Date(clock().getTime() + wait),
      });
    }
  }

  async function processOne(id) {
    const claimed = await refundDao.claimOne(id, clock(), LOCK_MS);
    return claimed ? execute(claimed) : null;
  }

  /** Trabajo periódico: hace las devoluciones pendientes y avisa (una vez por semana) las trabadas. */
  async function processDue({ max = 20 } = {}) {
    let done = 0;
    for (let i = 0; i < max; i++) {
      const claimed = await refundDao.claimDue(clock(), LOCK_MS);
      if (!claimed) break;
      const r = await execute(claimed);
      if (r?.status === 'hecha') done++;
    }
    const stuck = (await refundDao.findOpen()).filter(
      (r) =>
        r.method === 'mp' &&
        r.status === 'fallida' &&
        (!r.adminNotifiedAt || clock() - r.adminNotifiedAt > WEEK_MS),
    );
    if (stuck.length) {
      await notifier.notifyAdmins(...T.devolucionTrabadaParaAdmin(stuck));
      for (const r of stuck) await refundDao.markNotified(r._id, clock());
    }
    return done;
  }

  /** Pagos → "Intentar ahora". */
  async function retryNow(id) {
    const refund = await refundDao.findById(id);
    if (!refund) throw notFound('No encontramos esa devolución.');
    if (refund.method !== 'mp' || refund.status === 'hecha')
      throw badRequest('Esa devolución no se hace por Mercado Pago.');
    const result = await processOne(id);
    if (!result)
      throw conflict('El sistema la está intentando en este momento. Probá de nuevo en un par de minutos.');
    return result;
  }

  /** Pagos → "Ya la devolví" (manual) o "Ya la devolví yo" (una automática que no salió). */
  async function markDone(id) {
    const refund = await refundDao.findById(id);
    if (!refund) throw notFound('No encontramos esa devolución.');
    if (refund.status === 'hecha') return refund;
    if (refund.method === 'mp' && refund.status !== 'fallida') {
      throw badRequest('Esa devolución la está haciendo el sistema por Mercado Pago.');
    }
    const done = await refundDao.markDone(id, { doneAt: clock(), doneBy: 'admin' });
    const tenant = await userDao.findById(refund.tenant);
    if (tenant)
      await notifier.notify(tenant, ...T.devolucionAMano(tenant, refund.amount, refund.method === 'manual'));
    await closeReservationIfDone(refund.reservation);
    return done;
  }

  /**
   * Cómo va lo que se devuelve de una reserva cancelada. own: lo que cobró en efectivo, que se lo da ella; failed: lo que
   * Mercado Pago no pudo y el sistema sigue intentando; done: lo que ya se devolvió. El resto está saliendo por Mercado Pago.
   * Una cancelación de antes no tiene el detalle: es todo de ella.
   */
  async function leftFor(r) {
    const list = (await refundDao.findForReservation(r._id)).filter((x) => x.reason === 'cancelacion');
    if (!list.length) return { own: r.cancel.refund, failed: 0, done: 0 };
    const sum = (only) => list.filter(only).reduce((total, x) => total + x.amount, 0);
    return {
      own: sum((x) => x.method === 'manual' && x.status !== 'hecha'),
      failed: sum((x) => x.status === 'fallida'),
      done: sum((x) => x.status === 'hecha'),
    };
  }

  /**
   * Lo que devolvió ella de una reserva cancelada: lo cobrado en efectivo. Lo que Mercado Pago no pudo lo sigue intentando el
   * sistema; si se lo dio ella, lo marca en Pagos (markDone), donde dice cuánto es y por qué no salió. Devuelve
   * { amount, cash }, para el mail; null si no había nada de ella (también en una cancelación de antes, sin el detalle).
   */
  async function markReservationDone(reservationId) {
    const open = await refundDao.findOpenForReservation(reservationId);
    const hers = open.filter((r) => r.method === 'manual');
    for (const r of hers) await refundDao.markDone(r._id, { doneAt: clock(), doneBy: 'admin' });
    await closeReservationIfDone(reservationId);
    return hers.length ? { amount: hers.reduce((sum, r) => sum + r.amount, 0), cash: true } : null;
  }

  const listOpen = () => refundDao.findOpen();

  return {
    planForCancellation,
    planBoxChange,
    planMachine,
    undoBoxChange,
    processNow,
    surplus,
    processDue,
    retryNow,
    markDone,
    leftFor,
    markReservationDone,
    listOpen,
  };
}
