import { Machine, TermsVersion, Consent, Refund } from './models/catalog.model.js';

/** Máquinas que se alquilan con el turno. */
class CatalogMongoDao {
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

/** De quién es una devolución y de qué turno. */
const WHO_AND_TURN = [
  { path: 'tenant', select: 'name' },
  { path: 'reservation', select: 'date start end box', populate: { path: 'box', select: 'name' } },
];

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
  /**
   * Toma una devolución automática para procesarla (una sola vuelta a la vez). También la que quedó «procesando» con el
   * candado vencido: el servidor se reinició en el medio. La clave fija evita que se devuelva dos veces.
   */
  claimDue(now, lockMs) {
    return Refund.findOneAndUpdate(
      {
        method: 'mp',
        status: { $in: ['pendiente', 'fallida', 'procesando'] },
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
        status: { $in: ['pendiente', 'fallida', 'procesando'] },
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
      .populate(WHO_AND_TURN)
      .sort({ createdAt: 1 });
  }
  /** Las que se hicieron en ese lapso. */
  findDoneBetween(since, until) {
    return Refund.find({ status: 'hecha', doneAt: { $gte: since, $lt: until } }).populate(WHO_AND_TURN);
  }
  /** Los pagos que no correspondían y entraron en ese lapso, ya devueltos o no. */
  findSurplusBetween(since, until) {
    return Refund.find({ reason: 'sobrante', createdAt: { $gte: since, $lt: until } }).populate(WHO_AND_TURN);
  }
  /** Lo que falta devolver por la cancelación de una reserva. */
  findOpenForReservation(reservationId) {
    return Refund.find({ reservation: reservationId, reason: 'cancelacion', status: { $ne: 'hecha' } });
  }
  findForReservation(reservationId) {
    return Refund.find({ reservation: reservationId }).sort({ createdAt: 1 });
  }
  /** ¿Ya se le devolvió algo de esa reserva? */
  existsDone(reservationId, session = null) {
    return Refund.exists({ reservation: reservationId, status: 'hecha' }).session(session);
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
