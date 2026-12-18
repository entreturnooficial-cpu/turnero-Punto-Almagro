import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';

export const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main' }, // único por consultorio (índice de abajo)
    pricePerHour: Number,
    slotHours: Number,
    openMin: Number,
    closeMin: Number,
    openDays: [Number],
    depositPct: Number,
    cancelDays: Number,
    lateRefundPct: Number,
    terms: String,
    termsVersion: Number,
    // Reglas de reserva y pago
    bookingWeeksAhead: Number, // hasta cuántas semanas adelante se puede reservar
    payWindowMin: Number, // minutos para pagar antes de que se libere el turno
    maxBalances: { type: Number, default: undefined }, // turnos con saldo pendiente permitidos (null = sin tope)
    depositNonRefundable: Boolean, // la seña no se devuelve nunca si cancela la profesional
    rescheduleMax: Number, // veces que una profesional puede cambiar un turno de día (0 = no se puede)
    rescheduleDaysBefore: Number, // hasta cuántos días antes del turno
    // Aviso de datos personales (Ley 25.326)
    privacyText: String,
    privacyVersion: Number,
    // Facturación con ARCA (los datos del consultorio)
    billing: {
      cuit: String,
      businessName: String,
      address: String,
      pointOfSale: Number,
      activityStart: String, // AAAA-MM-DD
    },
  },
  { timestamps: true },
);

settingsSchema.plugin(siteScope);
settingsSchema.index({ site: 1, key: 1 }, { unique: true });

settingsSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret._id;
    delete ret.site;
    delete ret.key;
    return ret;
  },
});
