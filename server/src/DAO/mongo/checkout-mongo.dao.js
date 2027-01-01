import { Checkout } from './models/checkout.model.js';

class CheckoutMongoDao {
  async create(data, session = null) {
    const [checkout] = await Checkout.create([data], { session });
    return checkout;
  }

  findById(id) {
    return Checkout.findById(id);
  }

  /** Cobros por Mercado Pago todavía sin pago aprobado, creados después de `since`. */
  findOpenMp(since) {
    return Checkout.find({ provider: 'mercadopago', status: 'abierto', createdAt: { $gt: since } });
  }

  setLink(id, { url, mpPreferenceId }) {
    return Checkout.findByIdAndUpdate(id, { $set: { url, mpPreferenceId } }, { returnDocument: 'after' });
  }

  setLastPaymentStatus(id, status) {
    return Checkout.updateOne({ _id: id, status: 'abierto' }, { lastPaymentStatus: status });
  }

  /** Los cobros de esas reservas (sin contar saldos ni equipos). */
  findForReservations(ids) {
    return Checkout.find({ kind: 'reserva', reservations: { $in: ids } });
  }

  /** Toma el checkout para procesar un pago aprobado. Si dos avisos llegan juntos, uno solo lo logra. */
  claim(id, paymentId, instant) {
    return Checkout.findOneAndUpdate(
      { _id: id, status: 'abierto' },
      {
        $set: {
          status: 'aprobado',
          lastPaymentStatus: 'approved',
          mpPaymentId: String(paymentId),
          takenAt: instant,
        },
      },
      { returnDocument: 'after' },
    );
  }

  setStatus(id, status) {
    return Checkout.updateOne({ _id: id }, { status });
  }

  /**
   * Cobros tomados antes de `before` que no se terminaron de aplicar. También los que se cortaron cuando todavía no se
   * anotaba takenAt (los creados después de `since`).
   */
  findUnsettled(before, since) {
    return Checkout.find({
      status: { $ne: 'abierto' },
      settledAt: null,
      $or: [
        { takenAt: { $lte: before } },
        { takenAt: null, createdAt: { $gt: since }, updatedAt: { $lte: before } },
      ],
    });
  }

  /** Lo vuelve a tomar, si nadie lo hizo antes. */
  takeAgain({ _id, takenAt }, instant) {
    return Checkout.findOneAndUpdate(
      { _id, takenAt: takenAt ?? null, settledAt: null },
      { $set: { takenAt: instant } },
      { returnDocument: 'after' },
    );
  }

  /** Ya está aplicado (o devuelto). status: cómo quedó, si no estaba anotado. */
  settle(id, instant, status) {
    return Checkout.findByIdAndUpdate(
      id,
      { $set: { settledAt: instant, ...(status && { status }) } },
      { returnDocument: 'after' },
    );
  }

  /* ---------- Máquinas por horas que se están pagando ---------- */

  /** Los cobros que guardan alguna de esas máquinas ese día (también el que se está acreditando). */
  findHeldRentals(machineIds, date, instant, session = null) {
    return Checkout.find({
      'rental.machine': { $in: machineIds },
      'rental.date': date,
      'rental.holdUntil': { $gt: instant },
      status: { $in: ['abierto', 'aprobado'] },
    }).session(session);
  }

  /** Suelta lo que un turno tenía a medio pagar. Si igual se paga, al acreditarse se vuelve a controlar. */
  releaseRentals(reservationId, instant, session = null) {
    return Checkout.updateMany(
      { reservations: reservationId, 'rental.holdUntil': { $gt: instant } },
      { $set: { 'rental.holdUntil': instant } },
      { session },
    );
  }

  /** Ese cobro deja de guardar la máquina. */
  endHold(id, instant, session = null) {
    return Checkout.updateOne({ _id: id }, { $min: { 'rental.holdUntil': instant } }, { session });
  }
}

export const checkoutDao = new CheckoutMongoDao();
