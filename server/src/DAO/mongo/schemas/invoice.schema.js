import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * La nota de crédito C que anula una factura entera. Pasa por los mismos estados que la factura
 * (pendiente → incierta → emitida / rechazada / revisar) y también anota el número ANTES de mandarlo.
 */
const creditNoteSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['pendiente', 'incierta', 'emitida', 'rechazada', 'revisar'],
      required: true,
    },
    comprobante: { type: Object, required: true },
    by: { type: ObjectId, ref: 'User' }, // la administradora que la pidió
    number: Number,
    numberAt: Date,
    cae: String,
    caeDue: String,
    notes: [{ codigo: Number, mensaje: String, _id: false }],
  },
  { _id: false },
);

/**
 * Factura C mensual de una profesional por el alquiler de boxes (ARCA, WSFEv1).
 * Estados: pendiente → incierta (número anotado, esperando a ARCA) → emitida / rechazada / revisar.
 * Lo que se manda a ARCA queda congelado (comprobante + fingerprint); el número se anota ANTES de
 * mandarlo, así un corte no factura dos veces (se concilia en la corrida siguiente).
 * Una emitida pasa a «anulada» cuando sale su nota de crédito: sus turnos se pueden volver a facturar.
 */
export const invoiceSchema = new mongoose.Schema(
  {
    period: { type: String, required: true },
    from: String,
    to: String,
    tenant: { type: ObjectId, ref: 'User', required: true },
    env: { type: String, enum: ['prueba', 'real'], required: true },
    status: {
      type: String,
      enum: ['pendiente', 'incierta', 'emitida', 'rechazada', 'revisar', 'anulada'],
      required: true,
    },
    amount: { type: Number, required: true },
    hours: Number,
    reservations: [{ type: ObjectId, ref: 'Reservation' }],
    items: {
      type: [
        {
          date: String,
          space: String,
          start: Number,
          end: Number,
          hours: Number,
          machines: [String], // las que fueron por todo el turno
          // Las que se alquilaron por horas, con lo que salió cada una (ya incluido en amount).
          rentals: {
            type: [{ name: String, start: Number, end: Number, hours: Number, amount: Number, _id: false }],
            default: undefined,
          },
          amount: Number,
          _id: false,
        },
      ],
      default: undefined,
    },
    // El nombre de la profesional como figura en el padrón de ARCA al facturar; si no se pudo consultar, va el de la cuenta.
    receptorName: String,
    // Lo demás que se imprime, como estaba al facturar: si alguien se muda, la factura vieja no cambia.
    printed: {
      type: { tenantName: String, tenantAddress: String, businessName: String, businessAddress: String },
      default: undefined,
      _id: false,
    },
    comprobante: { type: Object, required: true },
    fingerprint: { type: String, required: true },
    emitterCuit: String,
    pointOfSale: Number,
    number: Number,
    numberAt: Date,
    runOwner: String,
    cae: String,
    caeDue: String,
    notes: [{ codigo: Number, mensaje: String, _id: false }],
    creditNote: creditNoteSchema,
    // Quién resolvió una factura (o su nota) que había quedado para revisar.
    review: {
      type: { action: String, by: { type: ObjectId, ref: 'User' }, at: Date },
      default: undefined,
      _id: false,
    },
  },
  { timestamps: true },
);
invoiceSchema.index({ tenant: 1, period: 1, env: 1 }, { unique: true });
invoiceSchema.set(
  'toJSON',
  jsonOptions((i) => {
    i.tenant = i.tenant && typeof i.tenant === 'object' && 'name' in i.tenant ? i.tenant : String(i.tenant);
    delete i.fingerprint;
    delete i.runOwner;
  }),
);

/** El ticket de acceso de ARCA (dura 12 horas y ARCA no da otro mientras ese valga: se guarda y se reusa). */
export const arcaTicketSchema = new mongoose.Schema({
  env: { type: String, required: true, unique: true },
  token: String,
  sign: String,
  vence: String,
});

/** Candados con vencimiento (una numeración de ARCA a la vez, el ticket de a uno). */
export const lockSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  owner: String,
  until: Date,
});
