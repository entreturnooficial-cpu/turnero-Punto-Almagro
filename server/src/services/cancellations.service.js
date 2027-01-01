import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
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
    let count = 0;
    for (const r of await reservationDao.findUnpaid(tenant._id)) {
      const data = { at: clock(), by: 'admin', refund: 0, rule, refunded: true };
      if (!(await reservationDao.cancel(r, data))) continue; // justo la pagó o se venció
      count++;
      await hooks.slotFreed?.(r.box, r.date);
    }
    return count;
  }

  /** La administradora marca que ya hizo la devolución ("Ya la devolví"). */
  async function markRefunded(id) {
    const r = await bookingsService.getFor({ role: 'admin' }, id);
    if (r.status !== 'cancelada' || !r.cancel?.refund)
      throw badRequest('Esta reserva no tiene una devolución pendiente.');
    if (r.cancel.refunded) throw conflict('Esa devolución ya estaba marcada como hecha.');
    await refundsService?.markReservationDone(r._id);
    const updated = (await reservationDao.findById(r._id)) ?? r;
    if (!updated.cancel?.refunded)
      throw conflict('Una parte de la devolución la está haciendo el sistema por Mercado Pago.');
    await notifier.notify(r.tenant, ...T.devolucionHecha(r.tenant, updated));
    return bookingsService.toDto(updated);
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

  return { preview, cancel, dropUnpaid, markRefunded, previewMachine, removeMachine };
}
