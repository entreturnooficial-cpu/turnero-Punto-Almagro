import mongoose from 'mongoose';

/**
 * Candado por box y día. Toda escritura que ocupa horario (reserva, bloqueo, rato libre) incrementa
 * este documento dentro de su transacción: dos escrituras sobre el mismo box y día no pueden
 * confirmarse a la vez, así nunca hay superposición (RN02).
 */
export const boxDaySchema = new mongoose.Schema({
  box: { type: mongoose.Schema.Types.ObjectId, ref: 'Box', required: true },
  date: { type: String, required: true },
  v: { type: Number, default: 0 },
});
boxDaySchema.index({ box: 1, date: 1 }, { unique: true });
