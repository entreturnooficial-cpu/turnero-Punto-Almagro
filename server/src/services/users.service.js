import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { badRequest, notFound } from '../handlers/errors/custom-error.js';
import { isActive, netIncome } from '../utils/reservation.util.js';
import { isPast, localNow } from '../utils/time.util.js';
import { cambioDeEstado } from '../utils/mail-templates.util.js';
import { legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { normalizeCuit } from '../utils/cuit.util.js';

export function createUsersService({ notifier, clock = () => new Date(), hooks = {} }) {
  /**
   * Inquilinos con lo que debe cada uno (saldos de turnos confirmados; overdue = de turnos que ya pasaron) y cuántas
   * reservas tiene por delante.
   */
  async function list({ status, role = 'tenant' }) {
    const instant = clock();
    const now = localNow(instant);
    const [users, debts, ahead] = await Promise.all([
      userDao.findMany({ role, status }),
      reservationDao.debts(now),
      reservationDao.countAheadByTenant(now, instant),
    ]);
    const byUser = new Map(debts.map((d) => [String(d._id), d]));
    const counts = new Map(ahead.map((a) => [String(a._id), a.count]));
    return users.map((u) => {
      const d = byUser.get(u.id);
      return {
        ...u.toJSON(),
        debt: d?.debt ?? 0,
        overdueDebt: d?.overdue ?? 0,
        activeReservations: counts.get(u.id) ?? 0,
      };
    });
  }

  /** La administradora cambia el precio arreglado, el teléfono o los datos fiscales de una profesional. */
  async function updateProfile(id, { category: _unused, ...patch }) {
    const user = await get(id);
    if (user.role !== 'tenant') throw badRequest('Solo se cambian los datos de los profesionales.');
    if (patch.cuit !== undefined) patch.cuit = normalizeCuit(patch.cuit);
    return userDao.updateProfile(id, patch);
  }

  async function get(id) {
    const user = await userDao.findById(id);
    if (!user) throw notFound('No encontramos a ese usuario.');
    return user;
  }

  /** Aprobar, rechazar o suspender a un inquilino (RF02), con su mail. mailed: si ese mail salió. */
  async function setStatus(id, status) {
    const user = await get(id);
    if (user.role !== 'tenant') throw badRequest('Solo se puede cambiar el estado de los profesionales.');
    if (user.status === status) return { user };
    const updated = await userDao.updateStatus(id, status);
    const dropped = status === 'suspendido' ? ((await hooks.tenantSuspended?.(updated)) ?? 0) : 0;
    const mailed = await notifier.notify(updated, ...cambioDeEstado[status](updated, dropped));
    // El domicilio fiscal se busca en ARCA por detrás, recién con la cuenta aprobada (si falla, lo carga la dueña).
    if (status === 'aprobado') void hooks.tenantApproved?.(updated);
    return { user: updated, mailed };
  }

  /** Ficha del inquilino: lo abonado, las horas usadas, las cancelaciones y lo que viene (tenantSummary). */
  async function summary(id) {
    const user = await get(id);
    const list = await reservationDao.findByTenant(user._id);
    const instant = clock();
    const now = localNow(instant);
    return {
      user,
      paid: list.reduce((a, r) => a + netIncome(r), 0),
      hours: list
        .filter((r) => r.status === 'confirmada' && isPast(r.date, r.end, now))
        .reduce((a, r) => a + (r.end - r.start) / 60, 0),
      cancelled: list.filter((r) => r.status === 'cancelada').length,
      upcoming: list.filter((r) => isActive(r, instant) && !isPast(r.date, r.end, now)),
      total: list.length,
      debt: list
        .filter((r) => r.status === 'confirmada')
        .reduce((a, r) => a + Math.max(0, r.total - r.paid), 0),
      consent: await legalDao.lastConsent(user._id),
    };
  }

  return { list, get, setStatus, summary, updateProfile };
}
