import { Invoice, ArcaTicket, Lock } from './models/invoice.model.js';

class InvoiceMongoDao {
  findRelevant(period, env, ids) {
    return Invoice.find({ env, $or: [{ period }, { reservations: { $in: ids } }] }).populate(
      'tenant',
      'name email cuit ivaCondition address',
    );
  }
  findUncertain(env) {
    return Invoice.find({ env, status: 'incierta' }).populate(
      'tenant',
      'name email cuit ivaCondition address',
    );
  }
  hasTaken(ids, env, excludeId) {
    return Invoice.exists({
      env,
      _id: { $ne: excludeId },
      status: { $in: ['emitida', 'incierta', 'revisar'] },
      reservations: { $in: ids },
    });
  }
  findForPeriod(period, env) {
    return Invoice.find({ period, env }).populate('tenant', 'name email cuit ivaCondition address');
  }
  findIssuedById(id) {
    return Invoice.findOne({ _id: id, status: 'emitida' }).populate(
      'tenant',
      'name cuit ivaCondition address',
    );
  }
  findIssuedForPeriod(period, env) {
    return Invoice.find({ period, env, status: 'emitida' })
      .sort({ number: 1 })
      .populate('tenant', 'name cuit ivaCondition address');
  }
  findOne(tenant, period, env) {
    return Invoice.findOne({ tenant, period, env });
  }
  /** Prepara (o vuelve a preparar) la factura de una profesional, solo si no está emitida, en duda o para revisar. */
  prepare(tenant, period, env, data) {
    return Invoice.findOneAndUpdate(
      { tenant, period, env, status: { $in: ['pendiente', 'rechazada'] } },
      {
        $set: {
          ...data,
          status: 'pendiente',
          number: null,
          numberAt: null,
          cae: null,
          caeDue: null,
          notes: [],
        },
      },
      { returnDocument: 'after' },
    );
  }
  async create(data) {
    try {
      return await Invoice.create(data);
    } catch (err) {
      if (err?.code === 11000) return null;
      throw err;
    }
  }
  /** Anota el número ANTES de mandarlo, solo si lo congelado no cambió y la factura sigue siendo de esta corrida. */
  reserveNumber(id, { fingerprint, number, emitterCuit, pointOfSale, owner, at }) {
    return Invoice.findOneAndUpdate(
      { _id: id, fingerprint, status: { $in: ['pendiente', 'rechazada', 'incierta'] } },
      { $set: { status: 'incierta', number, emitterCuit, pointOfSale, numberAt: at, runOwner: owner } },
      { returnDocument: 'after' },
    );
  }
  setResult(id, patch) {
    return Invoice.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' }).populate(
      'tenant',
      'name email cuit ivaCondition address',
    );
  }

  getTicket(env) {
    return ArcaTicket.findOne({ env }).lean();
  }
  saveTicket(env, t) {
    return ArcaTicket.findOneAndUpdate({ env }, { $set: { ...t, env } }, { upsert: true });
  }

  /** Toma un candado (o lo renueva si ya es de este dueño). Devuelve true si lo tiene. */
  async lock(key, owner, seconds, now) {
    try {
      const r = await Lock.findOneAndUpdate(
        { key, $or: [{ until: { $lte: now } }, { owner }] },
        { $set: { owner, until: new Date(now.getTime() + seconds * 1000) } },
        { upsert: true, returnDocument: 'after' },
      );
      return r?.owner === owner;
    } catch (err) {
      if (err?.code === 11000) return false; // otro lo tiene
      throw err;
    }
  }
  unlock(key, owner) {
    return Lock.deleteOne({ key, owner });
  }
}

export const invoiceDao = new InvoiceMongoDao();
