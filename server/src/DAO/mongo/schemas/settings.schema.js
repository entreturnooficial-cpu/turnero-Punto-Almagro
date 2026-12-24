import mongoose from 'mongoose';
import { BILLING_CONDITIONS } from '../../../utils/constants/settings.constants.js';
import { siteScope } from '../plugins/site-scope.plugin.js';

export const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main' }, // único por consultorio (índice de abajo)
    pricePerHour: Number,
    slotHours: Number,
    openMin: Number,
    closeMin: Number,
    openDays: [Number],
    openHolidays: [String], // feriados en los que igual se atiende ('AAAA-MM-DD')
    closedDates: [String], // otros días cerrados: puentes, vacaciones ('AAAA-MM-DD')
    payChoice: { type: String, enum: ['elige', 'sena', 'total'] }, // qué paga al reservar: lo que elija, la seña o todo
    depositPct: Number,
    priceByCategory: Boolean, // ¿las categorías de profesional cambian el precio? Si no, todas pagan lo mismo
    cancelDays: Number,
    lateRefundPct: Number,
    terms: String,
    termsVersion: Number,
    // Reglas de reserva y pago
    bookingWeeksAhead: Number, // hasta cuántas semanas adelante se puede reservar
    payWindowMin: Number, // minutos para pagar antes de que se libere el turno
    maxBalances: { type: Number, default: undefined }, // turnos con saldo pendiente permitidos (null = sin tope)
    depositCap: { type: Number, default: undefined }, // monto hasta el que se puede pagar con seña (null = sin tope)
    depositNonRefundable: Boolean, // la seña no se devuelve nunca si cancela la profesional
    rescheduleMax: Number, // veces que una profesional puede cambiar un turno de día (0 = no se puede)
    rescheduleDaysBefore: Number, // hasta cuántos días antes del turno
    // Aviso de datos personales (Ley 25.326)
    privacyText: String,
    privacyVersion: Number,
    // Facturación con ARCA (los datos del consultorio)
    // (Ingresos Brutos e inicio de actividades se sacaron: no hacen falta para facturar.)
    billing: {
      condition: { type: String, enum: BILLING_CONDITIONS, default: 'monotributo' },
      cuit: String,
      businessName: String,
      address: String,
      pointOfSale: Number,
      testedAt: Date, // la última vez que «Probar la conexión» anduvo con estos datos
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
