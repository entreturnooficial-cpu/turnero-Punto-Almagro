import { Category, Machine, TermsVersion, Consent, Refund } from './models/catalog.model.js';

/** Categorías de profesional y máquinas que se alquilan con el turno. */
class CatalogMongoDao {
  listCategories({ includeInactive = false } = {}) {
    return Category.find(includeInactive ? {} : { active: true }).sort({ order: 1, name: 1 });
  }
  findCategory(id) {
    return Category.findById(id);
  }
  countCategories() {
    return Category.countDocuments({ active: true });
  }
  createCategory(data) {
    return Category.create(data);
  }
  updateCategory(id, patch) {
    return Category.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' });
  }

  listMachines({ includeInactive = false } = {}) {
    return Machine.find(includeInactive ? {} : { active: true }).sort({ order: 1, name: 1 });
  }
  findMachines(ids) {
    return Machine.find({ _id: { $in: ids }, active: true });
  }
  findMachine(id) {
    return Machine.findById(id);
  }
  createMachine(data) {
    return Machine.create(data);
  }
  updateMachine(id, patch) {
    return Machine.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' });
  }
}

/** Historial del reglamento y constancias del aviso de datos personales. */
class LegalMongoDao {
  saveTermsVersion(version, text) {
    return TermsVersion.findOneAndUpdate(
      { version },
      { $setOnInsert: { version, text } },
      { upsert: true, returnDocument: 'after' },
    );
  }
  findTermsVersion(version) {
    return TermsVersion.findOne({ version });
  }

  findConsent(userId, version) {
    return Consent.findOne({ user: userId, version });
  }
  lastConsent(userId) {
    return Consent.findOne({ user: userId }).sort({ version: -1 });
  }
  async addConsent(data) {
    try {
      return await Consent.create(data);
    } catch (err) {
      if (err?.code === 11000) return Consent.findOne({ user: data.user, version: data.version });
      throw err;
    }
  }
}

/** Devoluciones (automáticas por Mercado Pago o a mano). */
class RefundMongoDao {
  createMany(list, session = null) {
    return Refund.create(list, { session, ordered: true });
  }
  findById(id) {
    return Refund.findById(id);
  }
  /** Ya devuelto (o en camino) de un pago de MP: para no devolver más de lo cobrado. */
  async refundedForPayment(mpPaymentId) {
    const list = await Refund.find({ mpPaymentId, status: { $ne: 'fallida' } });
    return list.reduce((a, r) => a + r.amount, 0);
  }
  existsSurplus(mpPaymentId) {
    return Refund.exists({ mpPaymentId, reason: 'sobrante' });
  }
  /** Toma una devolución automática para procesarla (una sola vuelta a la vez). */
  claimDue(now, lockMs) {
    return Refund.findOneAndUpdate(
      {
        method: 'mp',
        status: { $in: ['pendiente', 'fallida'] },
        $and: [
          { $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] },
          { $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
        ],
      },
      {
        $set: { status: 'procesando', lockedUntil: new Date(now.getTime() + lockMs) },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: 'after' },
    );
  }
  claimOne(id, now, lockMs) {
    return Refund.findOneAndUpdate(
      {
        _id: id,
        method: 'mp',
        status: { $in: ['pendiente', 'fallida'] },
        $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
      },
      {
        $set: { status: 'procesando', lockedUntil: new Date(now.getTime() + lockMs) },
        $inc: { attempts: 1 },
      },
      { returnDocument: 'after' },
    );
  }
  markDone(id, data) {
    return Refund.findByIdAndUpdate(
      id,
      { $set: { status: 'hecha', lockedUntil: null, lastError: null, ...data } },
      { returnDocument: 'after' },
    );
  }
  markFailed(id, { lastError, nextAttemptAt }) {
    return Refund.findByIdAndUpdate(
      id,
      { $set: { status: 'fallida', lockedUntil: null, lastError, nextAttemptAt } },
      { returnDocument: 'after' },
    );
  }
  markNotified(id, at) {
    return Refund.findByIdAndUpdate(id, { $set: { adminNotifiedAt: at } });
  }
  /** Las que la administradora tiene que mirar: manuales sin hacer y automáticas que no salieron. */
  findOpen() {
    return Refund.find({ status: { $ne: 'hecha' } })
      .populate('tenant', 'name')
      .populate({
        path: 'reservation',
        select: 'date start end box',
        populate: { path: 'box', select: 'name' },
      })
      .sort({ createdAt: 1 });
  }
  /** Lo que falta devolver por la cancelación de una reserva. */
  findOpenForReservation(reservationId) {
    return Refund.find({ reservation: reservationId, reason: 'cancelacion', status: { $ne: 'hecha' } });
  }
  findForReservation(reservationId) {
    return Refund.find({ reservation: reservationId }).sort({ createdAt: 1 });
  }
  /** Diferencias por cambio de box que la administradora todavía no devolvió en mano (la última primero). */
  findManualBoxChange(reservationId, session = null) {
    return Refund.find({
      reservation: reservationId,
      reason: 'cambio_box',
      method: 'manual',
      status: 'pendiente',
    })
      .sort({ createdAt: -1 })
      .session(session);
  }
  /** Saca una devolución que ya no corresponde, solo si nadie la hizo mientras tanto. */
  removePending(id, session = null) {
    return Refund.findOneAndDelete({ _id: id, status: 'pendiente' }, { session });
  }
}

export const catalogDao = new CatalogMongoDao();
export const legalDao = new LegalMongoDao();
export const refundDao = new RefundMongoDao();
