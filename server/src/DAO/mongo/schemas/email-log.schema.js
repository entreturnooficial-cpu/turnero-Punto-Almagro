import mongoose from 'mongoose';

/** Registro de cada mail enviado (o simulado en desarrollo). */
export const emailLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    to: { type: String, required: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    provider: { type: String, enum: ['resend', 'consola'], required: true },
    status: { type: String, enum: ['enviado', 'error'], required: true },
    error: String,
    files: { type: [String], default: undefined }, // cómo se llaman los adjuntos, si llevaba
  },
  { timestamps: true },
);
