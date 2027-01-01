import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';

/** Horario que usa Yanina (RF06, RN03): nadie puede reservarlo. */
export const blockSchema = new mongoose.Schema(
  {
    box: { type: mongoose.Schema.Types.ObjectId, ref: 'Box', required: true },
    date: { type: String }, // AAAA-MM-DD (bloqueo de un día)
    // Bloqueo semanal: todos los weekday desde fromDate, menos los días liberados (exceptions)
    recurring: { type: Boolean, default: false },
    weekday: { type: Number, min: 0, max: 6 },
    fromDate: String,
    exceptions: [String],
    start: { type: Number, required: true }, // minutos desde las 00:00
    end: { type: Number, required: true },
    note: { type: String, trim: true, default: '' },
    // Ratos libres que se quitaron al crear el bloqueo: se restauran si se deshace.
    replacedWindows: [{ start: Number, end: Number, _id: false }],
    // Bloqueos sueltos que se comió uno semanal al crearlo: también vuelven si se deshace.
    replacedBlocks: [{ date: String, start: Number, end: Number, note: String, _id: false }],
  },
  { timestamps: true },
);
blockSchema.index({ box: 1, date: 1 });
blockSchema.set(
  'toJSON',
  jsonOptions((r) => (r.box = String(r.box))),
);
