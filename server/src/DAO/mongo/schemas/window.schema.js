import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';
import { jsonOptions } from '../../../utils/to-json.util.js';

/** Rato libre publicado aparte, aunque no tenga la duración estándar (RF07). */
export const windowSchema = new mongoose.Schema(
  {
    box: { type: mongoose.Schema.Types.ObjectId, ref: 'Box', required: true },
    date: { type: String, required: true },
    start: { type: Number, required: true },
    end: { type: Number, required: true },
  },
  { timestamps: true },
);
windowSchema.plugin(siteScope);
windowSchema.index({ box: 1, date: 1 });
windowSchema.set(
  'toJSON',
  jsonOptions((r) => (r.box = String(r.box))),
);
