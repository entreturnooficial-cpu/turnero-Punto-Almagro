import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';

const { ObjectId } = mongoose.Schema.Types;

/** "Avisame si se libera": un inquilino espera un horario ocupado de un box en un día. */
export const waitlistSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    box: { type: ObjectId, ref: 'Box', required: true },
    date: { type: String, required: true },
    start: { type: Number, required: true },
    end: { type: Number, required: true },
  },
  { timestamps: true },
);
waitlistSchema.index({ box: 1, date: 1 });
waitlistSchema.index({ user: 1, box: 1, date: 1, start: 1, end: 1 }, { unique: true });
waitlistSchema.set(
  'toJSON',
  jsonOptions((r) => {
    r.box = String(r.box);
    r.user = String(r.user);
  }),
);
