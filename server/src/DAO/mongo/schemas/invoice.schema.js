import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';
import { jsonOptions } from '../../../utils/to-json.util.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Factura C mensual de una profesional por el alquiler de boxes (ARCA, WSFEv1).
 * Estados: pendiente → incierta (número anotado, esperando a ARCA) → emitida / rechazada / revisar.
 * Lo que se manda a ARCA queda congelado (comprobante + fingerprint); el número se anota ANTES de
 * mandarlo, así un corte no factura dos veces (se concilia en la corrida siguiente).
 */
export const invoiceSchema = new mongoose.Schema(
  {
    period: { type: String, required: true }, // AAAA-MM
    tenant: { type: ObjectId, ref: 'User', required: true },
    env: { type: String, enum: ['prueba', 'real'], required: true },
    status: {
      type: String,
      enum: ['pendiente', 'incierta', 'emitida', 'rechazada', 'revisar'],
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
          machines: [String],
          amount: Number,
          _id: false,
        },
      ],
      default: undefined,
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
  },
  { timestamps: true },
);
invoiceSchema.plugin(siteScope);
invoiceSchema.index({ tenant: 1, period: 1, env: 1 }, { unique: true });
invoiceSchema.set(
  'toJSON',
  jsonOptions((i) => {
    i.tenant = i.tenant && typeof i.tenant === 'object' && 'name' in i.tenant ? i.tenant : String(i.tenant);
    delete i.fingerprint;
    delete i.runOwner;
  }),
);

/**
 * El ticket de acceso de ARCA (dura 12 horas y ARCA no da otro mientras ese valga: se guarda y se reusa).
 * Es uno por ambiente para todo el sistema: el certificado es el mismo para todos los consultorios.
 */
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
