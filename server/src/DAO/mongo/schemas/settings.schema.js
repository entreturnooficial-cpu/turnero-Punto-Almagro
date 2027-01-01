import mongoose from 'mongoose';
import { waNumber } from '../../../utils/whatsapp.util.js';
import { photoSchema } from './photo.schema.js';

export const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main', unique: true },
    pricePerHour: Number,
    slotHours: Number,
    openMin: Number,
    closeMin: Number,
    openDays: [Number],
    openHolidays: [String], // feriados en los que igual se atiende ('AAAA-MM-DD')
    // Los días que cierra ella: vacaciones, un puente. message: el cartel que leen las profesionales ('' = ninguno)
    closures: [new mongoose.Schema({ from: String, to: String, message: { type: String, default: '' } })],
    closedDates: [String], // los que se cerraban de a uno, antes de closures: siguen cerrados ('AAAA-MM-DD')
    depositPct: Number,
    cancelDays: Number,
    lateRefundPct: Number,
    terms: String,
    termsVersion: Number,
    // Reglas de reserva y pago
    bookingWeeksAhead: Number, // hasta cuántas semanas adelante se puede reservar
    payWindowMin: Number, // minutos para pagar antes de que se libere el turno
    maxBalances: { type: Number, default: undefined }, // turnos con saldo pendiente permitidos (null = sin tope)
    depositFrom: { type: Number, default: undefined }, // desde cuántos turnos juntos se puede dejar seña (null = nunca)
    depositNonRefundable: Boolean, // la seña no se devuelve nunca si cancela la profesional
    rescheduleMax: Number, // veces que una profesional puede cambiar un turno de día (0 = no se puede)
    rescheduleDaysBefore: Number, // hasta cuántos días antes del turno
    // Alquiler de equipos por horas
    machineMinHours: Number, // lo mínimo que se alquila
    machinesMove: Boolean, // false = queda tomada todo el turno de quien la alquila
    // Para hablar con la administradora. Lo que esté vacío no se ofrece.
    whatsapp: String, // como lo escribió; para el link, utils/whatsapp.util.js
    contactEmail: String, // adónde llega la respuesta de quien contesta un mail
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
    // Cómo se ve la página (services/branding.service.js). Vacío: el logo y el verde de Punto Almagro.
    branding: {
      color: { type: String, default: '', match: /^(?:|#[0-9a-fA-F]{6})$/ },
      logo: { type: photoSchema({ width: Number, height: Number }), default: null }, // va arriba de la página y de los mails
      covers: [photoSchema({ title: String })], // las fotos de la pantalla de entrada, con lo que se ve en cada una
      cover: photoSchema(), // la única, de cuando era una sola: pasa a la lista con el primer cambio
    },
  },
  { timestamps: true },
);

settingsSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    delete ret._id;
    delete ret.key;
    delete ret.depositCap; // el tope de la seña: ya no se usa, pero queda en la base
    delete ret.branding; // se pide aparte, en /api/public/branding
    ret.whatsappLink = waNumber(ret.whatsapp) ?? ''; // el número para el link, para probarlo en Ajustes
    ret.closures = ret.closures.map(({ _id, ...closure }) => ({ id: String(_id), ...closure }));
    return ret;
  },
});
