import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { awaitsAnswer } from '../utils/reservation.util.js';
import { addDays } from '../utils/time.util.js';
import * as T from '../utils/mail-templates.util.js';

/**
 * Tareas automáticas. Cada una es idempotente: se puede correr de nuevo sin repetir avisos.
 * jobs/index.js las programa con node-cron; los tests las llaman directo.
 */
export function createJobsService({
  availabilityService,
  mpAccountService,
  refundsService,
  paymentsService,
  waitlistService,
  backupService,
  notifier,
  hooks,
  logger,
  clock,
  answerLink,
}) {
  /** Reservas no pagadas a tiempo → vencida, y se avisa a la lista de espera (RN10). */
  async function expireHolds() {
    // Antes de vencer nada, se terminan los pagos que quedaron a medias y se confirman los que MP ya aprobó (por si el
    // aviso no llegó).
    await paymentsService
      ?.finishPayments()
      .catch((err) => logger.warn({ err }, 'No se pudieron terminar los pagos que quedaron a medias'));
    await paymentsService
      ?.syncOpenCheckouts()
      .catch((err) => logger.warn({ err }, 'No se pudieron revisar los pagos de Mercado Pago'));
    const expired = [];
    for (const r of await reservationDao.findExpiredHolds(clock()))
      if (await reservationDao.expire(r._id, clock())) expired.push(r);
    if (!expired.length) return 0;
    await hooks.slotsFreed?.(expired);
    logger.info({ count: expired.length }, 'Reservas vencidas por falta de pago');
    return expired.length;
  }

  /**
   * Recordatorio a quienes tienen turno confirmado mañana (sendReminders de la demo). Devuelve cuántos salieron (sent)
   * y cuántos no (failed): esos quedan sin avisar, así se pueden mandar de nuevo.
   */
  async function sendReminders() {
    const tomorrow = addDays(availabilityService.now().date, 1);
    const list = await reservationDao.findNeedingReminder(tomorrow);
    const count = { sent: 0, failed: 0 };
    for (const r of list) {
      const at = clock();
      if (!(await reservationDao.claimReminder(r._id, at))) continue;
      let sent = false;
      try {
        const mail = T.recordatorioManana(r.tenant, r, awaitsAnswer(r) && answerLink(r));
        sent = await notifier.notify(r.tenant, ...mail, { again: true });
      } finally {
        if (!sent) await reservationDao.releaseReminder(r._id, at);
      }
      count[sent ? 'sent' : 'failed']++;
    }
    return count;
  }

  /** Renueva el pase de la cuenta de Mercado Pago conectada antes de que venza. */
  async function refreshMpToken() {
    return mpAccountService?.refreshIfNeeded() ?? false;
  }

  /** Devoluciones de Mercado Pago pendientes (y las que hay que reintentar). */
  async function processRefunds() {
    return refundsService?.processDue() ?? 0;
  }

  /** Copia de seguridad diaria cifrada. */
  async function dailyBackup() {
    return backupService?.run() ?? null;
  }

  return {
    dailyBackup,
    processRefunds,
    refreshMpToken,
    expireHolds,
    sendReminders,
    notifyOpened: waitlistService.notifyOpened,
  };
}
