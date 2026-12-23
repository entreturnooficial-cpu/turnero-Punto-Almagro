import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { refundFor, policyLines } from '../utils/refund-policy.util.js';
import { answered } from '../utils/reservation.util.js';
import { isPast } from '../utils/time.util.js';
import { CANCELLABLE_STATUS } from '../utils/constants/reservation.constants.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';
import * as T from '../utils/mail-templates.util.js';

export function createCancellationsService({
  settingsService,
  availabilityService,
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

  /** "Si cancelás hoy te devolvemos $X" (RF17). */
  async function preview(viewer, id) {
    const r = await bookingsService.getFor(viewer, id);
    assertCancellable(r);
    const settings = await settingsService.get();
    const refund = refundFor(settings, r, now(), { byAdmin: viewer.role === 'admin' });
    return { ...refund, policy: policyLines(settings) };
  }

  /** Cancelar (RF16): el inquilino según la política; la administración devuelve todo. */
  async function cancel(viewer, id) {
    const r = await bookingsService.getFor(viewer, id);
    assertCancellable(r);
    const byAdmin = viewer.role === 'admin';
    const settings = await settingsService.get();
    const refund = refundFor(settings, r, now(), { byAdmin });
    const updated = await reservationDao.cancel(
      r._id,
      r.status,
      {
        at: clock(),
        by: byAdmin ? 'admin' : 'tenant',
        refund: refund.amount,
        rule: refund.rule,
        refunded: refund.amount === 0,
      },
      answered(r, 'cancelado', clock()),
    );
    // Si dos pedidos llegan juntos, solo uno cancela.
    if (!updated) throw conflict('La reserva cambió mientras la cancelabas. Revisala de nuevo.');

    const tenant = r.tenant;
    const unpaidHold = r.status === 'pendiente_pago' && refund.amount === 0;
    if (!unpaidHold) {
      await notifier.notify(tenant, ...T.reservaCancelada(tenant, r, refund, byAdmin));
      if (!byAdmin) await notifier.notifyAdmins(...T.cancelacionParaAdmin(tenant, r, refund));
    }
    // Lo pagado por Mercado Pago se devuelve solo; lo que cobró la administradora en efectivo lo devuelve ella.
    if (refund.amount > 0) await refundsService?.planForCancellation(updated, refund.amount);
    await hooks.slotFreed?.(r.box._id, r.date);
    return { reservation: bookingsService.toDto(updated), refund };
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

  return { preview, cancel, markRefunded };
}
