import { Invoice, ArcaTicket, Lock } from './models/invoice.model.js';
import { Reservation } from './models/reservation.model.js';

const TENANT = 'name email cuit ivaCondition address';

class InvoiceMongoDao {
  findRelevant(period, env, ids) {
    return Invoice.find({ env, $or: [{ period }, { reservations: { $in: ids } }] }).populate(
      'tenant',
      'name email cuit ivaCondition address',
    );
  }
  findUncertain(env) {
    return Invoice.find({ env, status: 'incierta' }).sort({ number: 1 }).populate('tenant', TENANT);
  }
  hasTaken(ids, env, excludeId) {
    return Invoice.exists({
      env,
      _id: { $ne: excludeId },
      status: { $in: ['emitida', 'incierta', 'revisar'] },
      reservations: { $in: ids },
    });
  }
  /**
   * Para sacar ese turno. Si ya está en una factura emitida, en duda o para revisar, la devuelve: de ahí no se saca. La que se
   * esté armando con él deja de valer, porque cambia lo congelado: reserveNumber no le anota el número y no sale.
   */
  async releaseTurn(reservationId, env) {
    await Invoice.updateMany(
      { env, status: { $in: ['pendiente', 'rechazada'] }, reservations: reservationId },
      { $set: { fingerprint: 'sin efecto' } },
    );
    return Invoice.findOne({
      env,
      status: { $in: ['emitida', 'incierta', 'revisar'] },
      reservations: reservationId,
    }).select('status');
  }
  /** De qué fechas son las facturas emitidas de una profesional (sin las anuladas). */
  findIssuedDates(tenantId, env) {
    return Invoice.find({ tenant: tenantId, env, status: 'emitida' }).select('period from to');
  }
  findForPeriod(period, env) {
    return Invoice.find({ period, env }).populate('tenant', 'name email cuit ivaCondition address');
  }
  /** own: { tenant, env }, para que sea de esa profesional y de las que puede ver. */
  findIssuedById(id, own = {}) {
    return Invoice.findOne({ ...own, _id: id, status: { $in: ['emitida', 'anulada'] } }).populate(
      'tenant',
      'name cuit ivaCondition address',
    );
  }
  /** Las que ya se le hicieron a una profesional, también las anuladas: la más nueva primero. */
  findIssuedOf(tenant, env) {
    return Invoice.find({ tenant, env, status: { $in: ['emitida', 'anulada'] } }).sort({
      'comprobante.fecha': -1,
      number: -1,
    });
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
  /** ¿Siguen en pie todos esos turnos? */
  async turnsStand(ids) {
    const standing = await Reservation.countDocuments({ _id: { $in: ids }, status: 'confirmada' });
    return standing === ids.length;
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

  /* ---------- Notas de crédito ---------- */

  findById(id) {
    return Invoice.findById(id).populate('tenant', TENANT);
  }
  /** Facturas emitidas con turnos que después se cancelaron: [{ invoice, cancelled: [{ total }] }]. */
  async findToVoid(env) {
    const found = await Invoice.aggregate([
      { $match: { env, status: 'emitida' } },
      {
        $lookup: {
          from: Reservation.collection.name,
          localField: 'reservations',
          foreignField: '_id',
          pipeline: [{ $match: { status: 'cancelada' } }, { $project: { total: 1 } }],
          as: 'cancelled',
        },
      },
      {
        $match: {
          $or: [
            { 'cancelled.0': { $exists: true } },
            { 'creditNote.status': { $in: ['incierta', 'revisar'] } },
          ],
        },
      },
      { $project: { cancelled: 1 } },
    ]);
    const cancelled = new Map(found.map((x) => [String(x._id), x.cancelled]));
    const invoices = await Invoice.find({ _id: { $in: found.map((x) => x._id) } })
      .sort({ number: 1 })
      .populate('tenant', TENANT);
    return invoices.map((invoice) => ({ invoice, cancelled: cancelled.get(String(invoice._id)) }));
  }
  findUncertainCreditNotes(env, emitterCuit, pointOfSale) {
    return Invoice.find({ env, emitterCuit, pointOfSale, 'creditNote.status': 'incierta' }).populate(
      'tenant',
      TENANT,
    );
  }
  /** Prepara la nota de crédito, solo si la factura sigue emitida y no hay otra hecha, en duda o para revisar. */
  prepareCreditNote(id, { comprobante, by }) {
    return Invoice.findOneAndUpdate(
      {
        _id: id,
        status: 'emitida',
        $or: [
          { creditNote: { $exists: false } },
          { 'creditNote.status': { $in: ['pendiente', 'rechazada'] } },
        ],
      },
      { $set: { creditNote: { status: 'pendiente', comprobante, by, notes: [] } } },
      { returnDocument: 'after' },
    ).populate('tenant', TENANT);
  }
  /** Como reserveNumber: el número queda anotado antes de mandar la nota. */
  reserveCreditNoteNumber(id, { number, at }) {
    return Invoice.findOneAndUpdate(
      { _id: id, status: 'emitida', 'creditNote.status': { $in: ['pendiente', 'incierta'] } },
      {
        $set: {
          'creditNote.status': 'incierta',
          'creditNote.number': number,
          'creditNote.numberAt': at,
        },
      },
      { returnDocument: 'after' },
    );
  }
  /** Facturas, o notas de crédito, que ARCA no confirmó como nuestras: las resuelve la administradora. */
  findToReview(env) {
    return Invoice.find({
      env,
      $or: [{ status: 'revisar' }, { status: 'emitida', 'creditNote.status': 'revisar' }],
    })
      .sort({ number: 1 })
      .populate('tenant', TENANT);
  }
  setReview(id, review) {
    return Invoice.updateOne({ _id: id }, { $set: { review } });
  }
  /** De esas reservas, las que ya están en una factura vigente (o en duda). */
  async takenAmong(ids, env) {
    const list = await Invoice.distinct('reservations', {
      env,
      status: { $in: ['emitida', 'incierta', 'revisar'] },
      reservations: { $in: ids },
    });
    return new Set(list.map(String));
  }
  setCreditNoteStatus(id, status, notes) {
    return Invoice.updateOne(
      { _id: id },
      { $set: { 'creditNote.status': status, 'creditNote.notes': notes } },
    );
  }
  /**
   * Salió la nota: la factura queda anulada, en un solo paso. Se le cambia la clave (period) para que esas
   * mismas fechas se puedan volver a facturar: hay una sola factura por profesional y clave.
   */
  voidWithCreditNote(id, { period, from, to, number, cae, caeDue, notes, comprobante }) {
    return Invoice.findByIdAndUpdate(
      id,
      {
        $set: {
          status: 'anulada',
          period,
          from,
          to,
          'creditNote.status': 'emitida',
          'creditNote.number': number,
          'creditNote.cae': cae,
          'creditNote.caeDue': caeDue,
          'creditNote.notes': notes,
          ...(comprobante && { 'creditNote.comprobante': comprobante }),
        },
      },
      { returnDocument: 'after' },
    ).populate('tenant', TENANT);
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
