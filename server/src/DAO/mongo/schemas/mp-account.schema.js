import mongoose from 'mongoose';

/**
 * La cuenta de Mercado Pago que conectó la administradora (una sola: la del consultorio).
 * Los pases van cifrados (utils/crypto.util.js); en la respuesta de la API nunca salen.
 *  - status 'conectada': se cobra con esta cuenta.
 *  - status 'caida': Mercado Pago no renovó el pase (por ejemplo, le quitó el permiso a la aplicación): hay que volver a conectar.
 *  - simulated: cuenta de mentira para desarrollar sin credenciales (nunca en producción).
 */
export const mpAccountSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    status: { type: String, enum: ['conectada', 'caida'], required: true },
    simulated: { type: Boolean, default: false },
    mpUserId: String,
    name: String,
    email: String,
    siteId: String,
    liveMode: Boolean,
    accessToken: String, // cifrado
    refreshToken: String, // cifrado
    expiresAt: Date,
    connectedAt: Date,
    refreshedAt: Date,
    lastError: String,
  },
  { timestamps: true },
);

/** El "state" de OAuth: un solo uso, vence a los 15 minutos (índice TTL). */
export const mpOAuthStateSchema = new mongoose.Schema({
  state: { type: String, required: true, unique: true },
  verifier: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, required: true, expires: 15 * 60 },
});
