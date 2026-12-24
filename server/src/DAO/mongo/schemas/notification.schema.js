import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';
import { jsonOptions } from '../../../utils/to-json.util.js';

/** Aviso dentro de la app (la campanita). */
export const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    text: { type: String, required: true },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);
notificationSchema.plugin(siteScope);
notificationSchema.set('toJSON', jsonOptions());
