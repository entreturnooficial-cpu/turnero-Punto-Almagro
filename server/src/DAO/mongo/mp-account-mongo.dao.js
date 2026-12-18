import { MpAccount, MpOAuthState } from './models/mp-account.model.js';
import { Checkout } from './models/checkout.model.js';

const STATE_TTL_MS = 15 * 60 * 1000;

class MpAccountMongoDao {
  get() {
    return MpAccount.findOne({ key: 'main' });
  }

  /** Reemplaza la cuenta (conectar o reconectar). */
  save(data) {
    return MpAccount.findOneAndUpdate(
      { key: 'main' },
      { $set: { ...data, lastError: null }, $setOnInsert: { key: 'main' } },
      { upsert: true, returnDocument: 'after' },
    );
  }

  /** Pases renovados, solo si sigue siendo la misma cuenta. */
  updateTokens(mpUserId, data) {
    return MpAccount.findOneAndUpdate(
      { key: 'main', mpUserId },
      { $set: { ...data, status: 'conectada', lastError: null } },
      { returnDocument: 'after' },
    );
  }

  markDown(mpUserId, lastError) {
    return MpAccount.findOneAndUpdate(
      { key: 'main', mpUserId, status: 'conectada' },
      { $set: { status: 'caida', lastError } },
      { returnDocument: 'after' },
    );
  }

  remove() {
    return MpAccount.deleteOne({ key: 'main' });
  }

  createState(data) {
    return MpOAuthState.create(data);
  }

  /** Toma el state una sola vez (si no venció). */
  takeState(state, now) {
    return MpOAuthState.findOneAndDelete({
      state,
      createdAt: { $gt: new Date(now.getTime() - STATE_TTL_MS) },
    });
  }

  /** Mira un state sin gastarlo (para saber de qué consultorio es). */
  peekState(state, now) {
    return MpOAuthState.findOne({ state, createdAt: { $gt: new Date(now.getTime() - STATE_TTL_MS) } }).lean();
  }

  /** Las cuentas conectadas con ese usuario de Mercado Pago. */
  findByMpUser(mpUserId) {
    return MpAccount.find({ mpUserId, simulated: { $ne: true } })
      .limit(2)
      .lean();
  }

  /** Cobros por Mercado Pago abiertos hace poco (alguien puede estar pagando ahora). */
  countRecentOpenCheckouts(since) {
    return Checkout.countDocuments({ provider: 'mercadopago', status: 'abierto', createdAt: { $gt: since } });
  }
}

export const mpAccountDao = new MpAccountMongoDao();
