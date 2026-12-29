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

  /** Toma el checkout para procesar un pago aprobado. Si dos avisos llegan juntos, uno solo lo logra. */
  claim(id, paymentId) {
    return Checkout.findOneAndUpdate(
      { _id: id, status: 'abierto' },
      { $set: { status: 'aprobado', lastPaymentStatus: 'approved', mpPaymentId: String(paymentId) } },
      { returnDocument: 'after' },
    );
  }

  setStatus(id, status) {
    return Checkout.updateOne({ _id: id }, { status });
  }

  /* ---------- Máquinas por horas que se están pagando ---------- */

  /** Las que retienen alguna de esas máquinas ese día (todavía dentro del plazo para pagar). */
  findHeldRentals(machineIds, date, instant, session = null) {
    return Checkout.find({
      kind: 'maquina',
      status: 'abierto',
      'rental.machine': { $in: machineIds },
      'rental.date': date,
      'rental.holdUntil': { $gt: instant },
    }).session(session);
  }

  /** Suelta lo que estaba a medio pagar en ese turno. Si igual se paga, al acreditarse se vuelve a controlar. */
  releaseRentals(reservationId, instant, session = null) {
    return Checkout.updateMany(
      {
        kind: 'maquina',
        status: 'abierto',
        reservations: reservationId,
        'rental.holdUntil': { $gt: instant },
      },
      { $set: { 'rental.holdUntil': instant } },
      { session },
    );
  }
}

export const checkoutDao = new CheckoutMongoDao();
