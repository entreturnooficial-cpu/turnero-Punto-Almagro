import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';

/** Aviso dentro de la app (la campanita). */
export const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    text: { type: String, required: true },
    // A qué pantalla lleva y qué dice su botón: los del mail. Los avisos de antes no tienen.
    link: { type: new mongoose.Schema({ label: String, path: String }, { _id: false }) },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);
notificationSchema.set('toJSON', jsonOptions());
