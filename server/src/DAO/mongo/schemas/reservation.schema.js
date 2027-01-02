import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';
import {
  BOX_CHANGE_STATUS,
  RESERVATION_STATUS,
  PAY_TYPES,
  METHODS,
} from '../../../utils/constants/reservation.constants.js';
import { PAYMENT_KINDS, PAYMENT_STATUS } from '../../../utils/constants/payment.constants.js';

const { ObjectId } = mongoose.Schema.Types;

const paymentSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: PAYMENT_KINDS, required: true },
    method: { type: String, enum: METHODS, required: true },
    amount: { type: Number, required: true },
    status: { type: String, enum: PAYMENT_STATUS, required: true },
    mpPaymentId: String,
    mpAccount: String, // con qué cuenta de Mercado Pago se cobró (para devolver con la misma)
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

export const reservationSchema = new mongoose.Schema(
  {
    tenant: { type: ObjectId, ref: 'User', required: true, index: true },
    box: { type: ObjectId, ref: 'Box', required: true },
    date: { type: String, required: true },
    start: { type: Number, required: true },
    end: { type: Number, required: true },
    payType: { type: String, enum: PAY_TYPES, required: true },
    method: { type: String, enum: METHODS, required: true },
    total: { type: Number, required: true },
    paid: { type: Number, default: 0 },
    deposit: Number, // la seña que se informó al reservar (queda fija aunque cambie el porcentaje; si cambia el precio, con él)
    pricePerHour: Number, // el precio por hora del box que se cobró
    service: { type: String, trim: true, default: '' }, // qué va a hacer la profesional (lo ve la administradora)
    // Las que se suman al reservar van por todo el turno. Las alquiladas por horas llevan además a qué hora y
    // lo que se pagó por ellas (ya incluido en total y paid).
    machines: [
      {
        machine: { type: ObjectId, ref: 'Machine' },
        name: String,
        pricePerHour: Number,
        start: Number,
        end: Number,
        amount: Number,
        mpPaymentId: String,
        _id: false,
      },
    ],
    // Cambios de día
    rescheduleCount: { type: Number, default: 0 },
    policyFrom: { date: String, start: Number }, // la fecha más temprana que tuvo por cambios de ella (para la devolución)
    noticeFrom: { date: String, start: Number }, // la que tenía, si la administradora se lo adelantó sin que lo pidiera
    reschedules: [
      {
        from: { box: ObjectId, date: String, start: Number, end: Number },
        to: { box: ObjectId, date: String, start: Number, end: Number },
        price: { from: Number, to: Number, refund: Number }, // si al pasarlo de box cambió el precio, y lo que se devolvió
        by: { type: String, enum: ['tenant', 'admin'] },
        at: Date,
        _id: false,
      },
    ],
    // Si la administradora lo pasó de box por un imprevisto: lo que respondió la profesional, y el turno que
    // había elegido ella (puede volver a ese box otro día, al precio que tenía).
    boxChange: {
      status: { type: String, enum: BOX_CHANGE_STATUS },
      from: {
        box: ObjectId,
        date: String,
        start: Number,
        end: Number,
        total: Number,
        pricePerHour: Number,
        deposit: Number,
      },
      at: Date,
      answeredAt: Date,
    },
    status: { type: String, enum: RESERVATION_STATUS, required: true, index: true },
    heldFrom: Date, // cuándo se retuvo para pagarla (queda aunque venza o se cancele)
    holdUntil: Date,
    groupId: { type: String, index: true }, // reservas fijas semanales hechas juntas
    byAdmin: { type: Boolean, default: false },
    late: Boolean, // la cargó la administradora cuando el turno ya había empezado o pasado (o la sacó: ver removeLate)
    termsVersionAccepted: Number,
    cancel: {
      at: Date,
      by: { type: String, enum: ['tenant', 'admin'] },
      refund: Number,
      rule: String,
      refunded: Boolean,
    },
    payments: [paymentSchema],
    reminderSentAt: Date, // recordatorio del día anterior ya enviado
  },
  { timestamps: true },
);
reservationSchema.index({ box: 1, date: 1 });

// box y tenant: texto si no están poblados; el objeto (con su propio toJSON) si lo están.
const idOrDoc = (v) => (v && typeof v === 'object' && 'name' in v ? v : v && String(v));
reservationSchema.set(
  'toJSON',
  jsonOptions((r) => {
    r.box = idOrDoc(r.box);
    r.tenant = idOrDoc(r.tenant);
  }),
);
