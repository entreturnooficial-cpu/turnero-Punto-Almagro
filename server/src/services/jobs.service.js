import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { awaitsAnswer } from '../utils/reservation.util.js';
import { addDays } from '../utils/time.util.js';
import * as T from '../utils/mail-templates.util.js';

/**
 * Tareas automáticas. Cada una es idempotente: se puede correr de nuevo sin repetir avisos.
 * jobs/index.js las programa con node-cron; los tests las llaman directo.
 */
export function createJobsService({
  sitesService,
  signupService,
  availabilityService,
  mpAccountService,
  refundsService,
  paymentsService,
  backupService,
  notifier,
  hooks,
  logger,
  clock,
  answerLink,
}) {
  /** Reservas no pagadas a tiempo → vencida, y se avisa a la lista de espera (RN10). */
  async function expireHolds() {
    // Antes de vencer nada, se confirman los pagos que MP ya aprobó (por si el aviso no llegó).
    await paymentsService
      ?.syncOpenCheckouts()
      .catch((err) => logger.warn({ err }, 'No se pudieron revisar los pagos de Mercado Pago'));
    const expired = await reservationDao.findExpiredHolds(clock());
    let count = 0;
    for (const r of expired) {
      if (!(await reservationDao.expire(r._id, clock()))) continue;
      count++;
      await hooks.slotFreed?.(r.box, r.date);
    }
    if (count) logger.info({ count }, 'Reservas vencidas por falta de pago');
    return count;
  }

  /** Recordatorio a quienes tienen turno confirmado mañana (sendReminders de la demo). */
  async function sendReminders() {
    const tomorrow = addDays(availabilityService.now().date, 1);
    const list = await reservationDao.findNeedingReminder(tomorrow);
    let count = 0;
    for (const r of list) {
      if (!(await reservationDao.claimReminder(r._id, clock()))) continue;
      await notifier.notify(r.tenant, ...T.recordatorioManana(r.tenant, r, awaitsAnswer(r) && answerLink()));
      count++;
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

  // Cada tarea corre adentro de cada consultorio activo (lo que falle en uno no frena a los demás).
  // La copia de seguridad es una sola, de todo el sistema.
  const total = (list) => list.reduce((sum, n) => sum + (Number(n) || 0), 0);
  const perSite = (name, fn) => async () => total(await sitesService.forEachSite(name, fn));

  return {
    dailyBackup,
    processRefunds: perSite('devoluciones de Mercado Pago', processRefunds),
    refreshMpToken: async () =>
      (await sitesService.forEachSite('renovar el pase de Mercado Pago', refreshMpToken)).some(Boolean),
    warnPlans: perSite('avisos de la prueba', () => signupService?.warn() ?? 0),
    expireHolds: perSite('vencer reservas impagas', expireHolds),
    sendReminders: perSite('recordatorios de mañana', sendReminders),
  };
}
