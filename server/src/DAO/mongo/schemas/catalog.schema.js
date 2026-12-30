import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';
import { photoId, photoList } from '../../../utils/photo.util.js';
import { photoSchema } from './photo.schema.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Categoría de profesional (Médicos, Psicólogos, Esteticistas…) con su precio por hora.
 * "Quitar" una categoría la desactiva: las reservas viejas guardan su nombre y su precio.
 */
export const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    note: { type: String, trim: true, default: '' },
    pricePerHour: { type: Number, required: true, min: 0 },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
categorySchema.set('toJSON', jsonOptions());

/** Máquina o equipo que se alquila junto con el turno (precio por hora, en cualquier box). */
export const machineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    desc: { type: String, trim: true, default: '' },
    pricePerHour: { type: Number, required: true, min: 0 },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    photos: [photoSchema()], // la primera es la principal
    photo: photoSchema(), // la única, de cuando era una sola: pasa a la lista con el primer cambio
  },
  { timestamps: true },
);
machineSchema.set(
  'toJSON',
  jsonOptions((m) => {
    m.photos = photoList(m.photos, m.photo).map(photoId);
    m.hasPhoto = m.photos.length > 0;
    delete m.photo;
  }),
);

/** Cada versión del reglamento, con su texto: así se sabe qué aceptó cada reserva. */
export const termsVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true, unique: true },
    text: { type: String, required: true },
  },
  { timestamps: true },
);
termsVersionSchema.set('toJSON', jsonOptions());

/** Constancia de que una persona aceptó una versión del aviso de datos personales (Ley 25.326). */
export const consentSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    version: { type: Number, required: true },
    textHash: { type: String, required: true }, // SHA-256 del texto que se mostró
    ip: String,
    userAgent: String,
  },
  { timestamps: true },
);
consentSchema.index({ user: 1, version: 1 }, { unique: true });
consentSchema.set(
  'toJSON',
  jsonOptions((c) => (c.user = String(c.user))),
);

/**
 * Una devolución de plata. Las de Mercado Pago las hace el sistema (y reintenta si la cuenta no
 * tiene saldo); las de efectivo (o las que hace ella a mano) las marca la administradora.
 *  - reason 'cancelacion': la parte que corresponde según la política.
 *  - reason 'sobrante': un pago que no correspondía (repetido, tardío con el turno tomado, de una
 *    reserva cancelada mientras se pagaba): se devuelve entero.
 *  - reason 'cambio_box': la diferencia, cuando la administradora pasa el turno a un box más barato.
 *  - reason 'maquina': lo que se pagó por una máquina alquilada por horas que se quitó del turno.
 */
export const refundSchema = new mongoose.Schema(
  {
    reservation: { type: ObjectId, ref: 'Reservation', index: true },
    tenant: { type: ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true, min: 0 },
    reason: { type: String, enum: ['cancelacion', 'sobrante', 'cambio_box', 'maquina'], required: true },
    method: { type: String, enum: ['mp', 'manual'], required: true },
    mpPaymentId: String,
    mpAccount: String, // la cuenta de MP con la que se cobró: se devuelve con esa
    status: {
      type: String,
      enum: ['pendiente', 'procesando', 'hecha', 'fallida'],
      default: 'pendiente',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: Date,
    lockedUntil: Date,
    lastError: String,
    mpRefundId: String,
    idempotencyKey: { type: String, required: true },
    doneAt: Date,
    doneBy: { type: String, enum: ['sistema', 'admin'] },
    adminNotifiedAt: Date,
  },
  { timestamps: true },
);
refundSchema.set(
  'toJSON',
  jsonOptions((r) => {
    r.reservation =
      r.reservation &&
      (typeof r.reservation === 'object' && 'date' in r.reservation ? r.reservation : String(r.reservation));
    r.tenant = r.tenant && (typeof r.tenant === 'object' && 'name' in r.tenant ? r.tenant : String(r.tenant));
    delete r.idempotencyKey;
    delete r.lockedUntil;
  }),
);
