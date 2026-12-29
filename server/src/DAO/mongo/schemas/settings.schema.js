import mongoose from 'mongoose';

export const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    pricePerHour: Number,
    slotHours: Number,
    openMin: Number,
    closeMin: Number,
    openDays: [Number],
    openHolidays: [String], // feriados en los que igual se atiende ('AAAA-MM-DD')
    closedDates: [String], // otros días cerrados: puentes, vacaciones ('AAAA-MM-DD')
    depositPct: Number,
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
    // Máquinas alquiladas por horas
    machineMinHours: Number, // lo mínimo que se alquila una
    machinesMove: Boolean, // false = queda tomada todo el turno de quien la alquila, aunque pague menos horas
    // Aviso de datos personales (Ley 25.326)
    privacyText: String,
    privacyVersion: Number,
    // Facturación con ARCA (los datos del consultorio)
    // (Ingresos Brutos e inicio de actividades se sacaron: no hacen falta para facturar.)
    billing: {
      cuit: String,
      businessName: String,
      address: String,
      pointOfSale: Number,
    },
  },
  { timestamps: true },
);

settingsSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret._id;
    delete ret.key;
    return ret;
  },
});
