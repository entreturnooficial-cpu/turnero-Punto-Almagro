import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';
import { photoId, photoList } from '../../../utils/photo.util.js';
import { photoSchema } from './photo.schema.js';

export const boxSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    desc: { type: String, trim: true, default: '' }, // qué tiene
    ideal: { type: String, trim: true, default: '' }, // para qué es ideal: «consultas y nutrición»
    // Precio por hora propio del box. Si lo tiene, todas las profesionales pagan eso en este box;
    // Lo pone la administradora en Ajustes. null = todavía no se lo puso: vale el general (settings.pricePerHour).
    pricePerHour: { type: Number, min: 0, default: null },
    order: { type: Number, default: 0 },
    // Un box inactivo no aparece en la agenda ni se puede reservar (las reservas hechas se mantienen).
    active: { type: Boolean, default: true },
    photos: [photoSchema()], // la primera es la principal
    photo: photoSchema(), // la única, de cuando era una sola: pasa a la lista con el primer cambio
  },
  { timestamps: true },
);
boxSchema.set(
  'toJSON',
  jsonOptions((b) => {
    b.photos = photoList(b.photos, b.photo).map(photoId);
    b.hasPhoto = b.photos.length > 0;
    delete b.photo;
  }),
);
