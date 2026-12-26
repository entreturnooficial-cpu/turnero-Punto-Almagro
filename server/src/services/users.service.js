import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { badRequest, notFound } from '../handlers/errors/custom-error.js';
import { isActive, netIncome } from '../utils/reservation.util.js';
import { isPast, localNow } from '../utils/time.util.js';
import { cambioDeEstado } from '../utils/mail-templates.util.js';
import { catalogDao, legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { normalizeCuit } from '../utils/cuit.util.js';

export function createUsersService({ notifier, clock = () => new Date(), hooks = {} }) {
  /** Inquilinos con lo que debe cada uno (saldos de turnos confirmados; overdue = de turnos que ya pasaron). */
  async function list({ status, role = 'tenant' }) {
    const [users, debts] = await Promise.all([
      userDao.findMany({ role, status }),
      reservationDao.debts(localNow(clock()).date),
    ]);
    const byUser = new Map(debts.map((d) => [String(d._id), d]));
    return users.map((u) => {
      const d = byUser.get(String(u._id));
      return { ...u.toJSON(), debt: d?.debt ?? 0, overdueDebt: d?.overdue ?? 0 };
    });
  }

  /** La administradora cambia la categoría, el precio arreglado o los datos fiscales de una profesional. */
  async function updateProfile(id, patch) {
    const user = await get(id);
    if (user.role !== 'tenant') throw badRequest('Solo se cambian los datos de los profesionales.');
    if (patch.category) {
      const category = await catalogDao.findCategory(patch.category);
      if (!category || !category.active) throw badRequest('Esa categoría ya no existe. Elegí otra.');
    }
    if (patch.cuit !== undefined) patch.cuit = normalizeCuit(patch.cuit);
    return userDao.updateProfile(id, patch);
  }

  async function get(id) {
    const user = await userDao.findById(id);
    if (!user) throw notFound('No encontramos a ese usuario.');
    return user;
  }

  /** Aprobar, rechazar o suspender a un inquilino (RF02), con su mail. */
  async function setStatus(id, status) {
    const user = await get(id);
    if (user.role !== 'tenant') throw badRequest('Solo se puede cambiar el estado de los profesionales.');
    if (user.status === status) return user;
    const updated = await userDao.updateStatus(id, status);
    await notifier.notify(updated, ...cambioDeEstado[status](updated));
    // El domicilio fiscal se busca en ARCA por detrás, recién con la cuenta aprobada (si falla, lo carga la dueña).
    if (status === 'aprobado') void hooks.tenantApproved?.(updated);
    return updated;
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
      hours: list.filter((r) => r.status === 'confirmada').reduce((a, r) => a + (r.end - r.start) / 60, 0),
      cancelled: list.filter((r) => r.status === 'cancelada').length,
      upcoming: list.filter((r) => isActive(r, instant) && !isPast(r.date, r.end, now)),
      total: list.length,
      debt: list
        .filter((r) => r.status === 'confirmada')
        .reduce((a, r) => a + Math.max(0, r.total - r.paid), 0),
      consent: await legalDao.lastConsent(user._id),
      category: user.category ? await catalogDao.findCategory(user.category) : null,
    };
  }

  return { list, get, setStatus, summary, updateProfile };
}
