import { Checkout } from './models/checkout.model.js';

class CheckoutMongoDao {
  create(data) {
    return Checkout.create(data);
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
}

export const checkoutDao = new CheckoutMongoDao();
