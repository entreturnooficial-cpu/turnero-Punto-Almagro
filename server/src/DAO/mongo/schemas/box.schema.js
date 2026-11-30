import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';

export const boxSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    desc: { type: String, trim: true, default: '' },
    order: { type: Number, default: 0 },
    // Un box inactivo no aparece en la agenda ni se puede reservar (las reservas hechas se mantienen).
    active: { type: Boolean, default: true },
    photo: { key: String, mime: String },
  },
  { timestamps: true },
);
boxSchema.set(
  'toJSON',
  jsonOptions((b) => {
    b.hasPhoto = Boolean(b.photo?.key);
    delete b.photo;
  }),
);
