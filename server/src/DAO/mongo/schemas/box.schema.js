import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';
import { jsonOptions } from '../../../utils/to-json.util.js';

export const boxSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    desc: { type: String, trim: true, default: '' },
    // Precio por hora propio del box. Si lo tiene, todas las profesionales pagan eso en este box;
    // null = cada una paga el de su categoría (o el general de los ajustes).
    pricePerHour: { type: Number, min: 0, default: null },
    order: { type: Number, default: 0 },
    // Un box inactivo no aparece en la agenda ni se puede reservar (las reservas hechas se mantienen).
    active: { type: Boolean, default: true },
    photo: { key: String, mime: String },
  },
  { timestamps: true },
);
boxSchema.plugin(siteScope);
boxSchema.set(
  'toJSON',
  jsonOptions((b) => {
    b.hasPhoto = Boolean(b.photo?.key);
    delete b.photo;
  }),
);
