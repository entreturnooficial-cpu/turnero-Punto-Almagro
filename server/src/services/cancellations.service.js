import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { refundDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { leftDeposit, machineRefundFor, refundFor, policyLines } from '../utils/refund-policy.util.js';
import { answered, awaitsAnswer } from '../utils/reservation.util.js';
import { isPast } from '../utils/time.util.js';
import { money } from '../utils/money.util.js';
import { CANCELLABLE_STATUS } from '../utils/constants/reservation.constants.js';
import { AppError, badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';
import * as T from '../utils/mail-templates.util.js';

/** La página vuelve a mostrar cuánto se devuelve y pide que lo confirme de nuevo. */
const refundChanged = ({ amount, rule }) =>
  new AppError(
    409,
    'REFUND_CHANGED',
    `Lo que se devuelve cambió mientras mirabas: ahora ${amount > 0 ? `son ${money(amount)}` : 'no se devuelve nada'}. Si igual querés cancelar, confirmalo de nuevo.`,
    { amount, rule },
  );

export function createCancellationsService({
  settingsService,
  availabilityService,
  machinesService,
  bookingsService,
  invoicesService,
  notifier,
  hooks,
  clock,
  refundsService,
}) {
  const now = () => availabilityService.now();

  function assertCancellable(r) {
    if (!CANCELLABLE_STATUS.includes(r.status)) throw badRequest('Esta reserva ya no se puede cancelar.');
    if (isPast(r.date, r.start, now())) throw badRequest('El turno ya empezó: no se puede cancelar.');
  }

  /**
   * Con seña se reservan depositFrom turnos o más juntos. Si todavía no los pagó y cancela alguno, los que quedan
   * pueden no alcanzar: esos se pagan enteros (si no, con cuatro y cancelar tres se dejaba seña por uno solo).
   * Devuelve cuántos quedan así; 0 si no cambia nada. Cuando fijó menos porque había semanas ocupadas, cuentan los que
   * reservó. Lo que cancela la administración no le cambia nada.
   */
  async function leftWithoutDeposit(r, settings, byAdmin) {
    const from = settings.depositFrom;
    if (byAdmin || !r.groupId || r.payType !== 'sena' || r.status !== 'pendiente_pago' || !(from > 1))
      return 0;
    const [booked, unpaid] = await Promise.all([
      reservationDao.countGroup(r.groupId),
      reservationDao.findGroup(r.groupId, 'pendiente_pago'),
    ]);
    const left = unpaid.filter((x) => String(x._id) !== String(r._id)).length;
    return left < Math.min(from, booked) ? left : 0;
  }

  /** "Si cancelás hoy te devolvemos $X" (RF17). */
  async function preview(viewer, id) {
    const r = await bookingsService.getFor(viewer, id);
    assertCancellable(r);
    const settings = await settingsService.get();
    const byAdmin = viewer.role === 'admin';
    const refund = refundFor(settings, r, now(), { byAdmin });
    const whole = await leftWithoutDeposit(r, settings, byAdmin);
    return {
      ...refund,
      ...(whole && {
        note: `${whole > 1 ? `Los otros ${whole} turnos que reservaste con este los vas` : 'El otro turno que reservaste con este lo vas'} a tener que pagar completo${whole > 1 ? 's' : ''}: con seña se reservan ${settings.depositFrom} o más juntos.`,
      }),
      policy: policyLines(settings, { sena: settings.depositFrom !== null || leftDeposit(r) }),
    };
  }

  /**
   * Cancelar (RF16): el inquilino según la política; la administración devuelve todo.
   * shown: cuánto se le mostró que se devuelve. Si ya no es eso (pasó el plazo con la ventana abierta, cambió la regla o
   * entró un pago), no se cancela: se le dice cuánto es ahora.
   */
  async function cancel(viewer, id, { refund: shown } = {}) {
    const r = await bookingsService.getFor(viewer, id);
    assertCancellable(r);
    const byAdmin = viewer.role === 'admin';
    const settings = await settingsService.get();
    const refund = refundFor(settings, r, now(), { byAdmin });
    if (shown !== undefined && shown !== refund.amount) throw refundChanged(refund);
    const updated = await reservationDao.cancel(
      r,
      {
        at: clock(),
        by: byAdmin ? 'admin' : 'tenant',
        refund: refund.amount,
        rule: refund.rule,
        refunded: refund.amount === 0,
      },
      answered(r, 'cancelado', clock()),
    );
    // Si dos pedidos llegan juntos, solo uno cancela. Tampoco si en el medio entró un pago o se quitó una máquina.
    if (!updated) throw conflict('La reserva cambió mientras la cancelabas. Revisala de nuevo.');

    // Recién ahora, con este ya cancelado: si cancela dos a la vez, el último ve lo que hizo el otro.
    if (await leftWithoutDeposit(r, settings, byAdmin)) await reservationDao.payGroupInFull(r.groupId);

    const tenant = r.tenant;
    const unpaidHold = r.status === 'pendiente_pago' && refund.amount === 0;
    // Lo pagado por Mercado Pago se devuelve solo; lo que cobró la administradora en efectivo lo devuelve ella.
    const refunds = refund.amount > 0 ? await refundsService.planForCancellation(updated, refund.amount) : [];
    // Si suelta ella un turno que no pagó, no hace falta contárselo a nadie; si se lo saca la administración, sí.
    if (!unpaidHold || byAdmin)
      await notifier.notify(tenant, ...T.reservaCancelada(tenant, r, refund, byAdmin));
    if (!unpaidHold && !byAdmin)
      await notifier.notifyAdmins(...T.cancelacionParaAdmin(tenant, r, refund, refunds));
    await refundsService.processNow(refunds);
    await hooks.slotFreed?.(r.box._id, r.date);
    return { reservation: bookingsService.toDto(updated), refund };
  }

  /**
   * Al suspender una cuenta se suelta lo que tenía esperando el pago: si no, podía pagarlo igual y quedarse con turnos
   * nuevos. Si lo paga con un link que había dejado abierto, se le devuelve. Devuelve cuántos turnos soltó.
   */
  async function dropUnpaid(tenant) {
    const rule = 'Se suspendió la cuenta antes de que se pagara.';
    const dropped = [];
    for (const r of await reservationDao.findUnpaid(tenant._id)) {
      const data = { at: clock(), by: 'admin', refund: 0, rule, refunded: true };
      if (await reservationDao.cancel(r, data)) dropped.push(r); // si no, justo la pagó o se venció
    }
    await hooks.slotsFreed?.(dropped);
    return dropped.length;
  }

  /** De una cancelada, lo que falta devolver y a quién le toca (refunds.leftFor). null si no falta nada. */
  async function refundLeft(r) {
    if (r.status !== 'cancelada' || !r.cancel?.refund || r.cancel.refunded) return null;
    return (await refundsService?.leftFor(r)) ?? null;
  }

  /** La administradora marca que ya hizo la devolución ("Ya la devolví"). */
  async function markRefunded(id) {
    const r = await bookingsService.getFor({ role: 'admin' }, id);
    if (r.status !== 'cancelada' || !r.cancel?.refund)
      throw badRequest('Esta reserva no tiene una devolución pendiente.');
    if (r.cancel.refunded) throw conflict('Esa devolución ya estaba marcada como hecha.');
    const done = await refundsService?.markReservationDone(r._id);
    const updated = (await reservationDao.findById(r._id)) ?? r;
    // Si lo de Mercado Pago todavía está saliendo, lo que devolvió ella ya quedó anotado: se cierra sola cuando salga.
    if (!done && !updated.cancel?.refunded)
      throw conflict('Esa devolución la está haciendo el sistema por Mercado Pago.');
    await notifier.notify(r.tenant, ...T.devolucionHecha(r.tenant, updated, done ?? undefined));
    return bookingsService.toDto(updated);
  }

  /**
   * Saca un turno que la administradora cargó por error, si ya empezó o ya pasó: esos no se pueden cancelar. Da lo mismo si
   * lo cargó antes de la hora o después. Queda cancelado y no cuenta en ningún lado, tampoco lo que se había anotado que
   * pagó. Si lo estaba pagando por Mercado Pago, ese pago vuelve solo, como con cualquier reserva cancelada. mailed: si salió
   * el mail que se lo cuenta a la profesional.
   */
  async function removeLate(id) {
    const r = await bookingsService.getFor({ role: 'admin' }, id);
    if (!r.byAdmin || !isPast(r.date, r.start, now()))
      throw badRequest('Solo se saca un turno que cargaste vos y que ya empezó.');
    if (r.status !== 'confirmada')
      throw conflict(r.late ? 'Ese turno ya lo habías sacado.' : 'Ese turno ya está cancelado.');
    if (r.payments.some((p) => p.method === 'mp'))
      throw conflict(
        `Ese turno ya tiene un pago por Mercado Pago: no se puede sacar. Si está mal, hablalo con ${r.tenant.name}.`,
      );
    const rule = 'Se había cargado por error.';
    const updated = await reservationDao.inTransaction(async (session) => {
      // Si lo había pasado a un consultorio más barato y ya le dio la diferencia, esa plata se movió de verdad.
      if (await refundDao.existsDone(r._id, session))
        throw conflict(
          `Ya le devolviste plata de ese turno por el cambio de consultorio: no se puede sacar. Si está mal, hablalo con ${r.tenant.name}.`,
        );
      const data = { at: clock(), by: 'admin', refund: 0, rule, refunded: true };
      const saved = await reservationDao.removeLate(r, data, session);
      if (!saved) throw conflict('El turno cambió mientras lo sacabas. Revisalo de nuevo.');
      // Y si todavía no se la dio, ya no se la tiene que dar: era parte de lo que se había anotado que pagó.
      await refundsService.undoBoxChange(r._id, Infinity, session);
      // Al final y sin la session, para ver lo último: puede que lo estén facturando en este mismo momento.
      const invoice = await invoicesService.releaseTurn(r._id);
      if (invoice)
        throw conflict(
          invoice.status === 'emitida'
            ? 'Ese turno ya está en una factura: primero anulala, desde Facturación.'
            : 'Ese turno está en una factura sin confirmar: primero resolvela, desde Facturación.',
        );
      return saved;
    });
    const mailed = await notifier.notify(r.tenant, ...T.turnoSacado(r.tenant, r, { today: now().date }));
    return { reservation: bookingsService.toDto(updated), mailed };
  }

  /* ---------- Quitar una máquina alquilada por horas (el turno sigue en pie) ---------- */

  /** La máquina que se quiere quitar ({ machineId, start }) y lo que se devuelve por ella. */
  async function rentalToRemove(viewer, id, which) {
    const r = await bookingsService.getFor(viewer, id);
    const machine = machinesService.findRental(r, which);
    if (!machine) throw notFound('Ese equipo ya no está en el turno.');
    if (r.status !== 'confirmada' || isPast(r.date, r.end, now()))
      throw badRequest('En ese turno ya no se pueden quitar equipos.');
    const byAdmin = viewer.role === 'admin';
    const refund = machineRefundFor(await settingsService.get(), r, machine, now(), { byAdmin });
    return { r, machine, refund, byAdmin };
  }

  async function previewMachine(viewer, id, which) {
    return (await rentalToRemove(viewer, id, which)).refund;
  }

  /** La profesional, con la anticipación de la política; la administradora, cuando quiera. */
  async function removeMachine(viewer, id, which) {
    const { r, machine, refund, byAdmin } = await rentalToRemove(viewer, id, which);
    if (!refund.allowed) throw badRequest(refund.rule);
    const locks = [{ boxId: machine.machine, date: r.date }];
    const { updated, refunds } = await availabilityDao.withBoxDayLocks(locks, async (session) => {
      const saved = await reservationDao.removeMachine(r, machine, session, { waiting: awaitsAnswer(r) });
      // Si dos pedidos llegan juntos, uno solo la quita y se devuelve una sola vez.
      if (!saved) throw conflict('El turno cambió mientras quitabas el equipo. Revisalo de nuevo.');
      // La devolución se anota junto con el cambio: no puede quedar una cosa sin la otra.
      return {
        updated: saved,
        refunds: await refundsService.planMachine(r, machine, refund.amount, session),
      };
    });
    await notifier.notify(r.tenant, ...T.maquinaQuitada(r.tenant, r, machine, byAdmin));
    if (!byAdmin) await notifier.notifyAdmins(...T.maquinaQuitadaParaAdmin(r.tenant, r, machine, refunds));
    await refundsService.processNow(refunds);
    return { reservation: bookingsService.toDto(updated), refund };
  }

  return { preview, cancel, dropUnpaid, refundLeft, markRefunded, removeLate, previewMachine, removeMachine };
}
