import mongoose from 'mongoose';
import { ROLES, USER_STATUS } from '../../../utils/constants/user.constants.js';

export const userSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ROLES, default: 'tenant', index: true },
    // Cuenta de soporte de Entreturno (administración): no recibe los avisos de la administración
    // mientras haya otra administradora (la dueña). Si es la única, sí, para que no se pierda ninguno.
    support: { type: Boolean, default: false },
    status: { type: String, enum: USER_STATUS, default: 'pendiente', index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    profession: { type: String, trim: true, default: '' },
    // Precio por hora que la administradora arregló con esta profesional: vale en cualquier box y le gana al del
    // box. null = no hay arreglo.
    agreedPrice: { type: Number, min: 1, default: null },
    address: { type: String, trim: true, default: '' }, // domicilio fiscal, para la factura
    cuit: { type: String, trim: true, default: '' },
    ivaCondition: {
      type: String,
      enum: ['', 'monotributo', 'responsable_inscripto', 'exento', 'consumidor_final'],
      default: '',
    },
    // Confirmación del mail al registrarse (las cuentas viejas, sin el campo, cuentan como confirmadas)
    emailVerified: { type: Boolean },
    emailTokenHash: { type: String, select: false },
    emailTokenExpires: { type: Date, select: false },
    passwordHash: { type: String, required: true, select: false },
    // Se incrementa al cambiar la contraseña: invalida las sesiones abiertas.
    tokenVersion: { type: Number, default: 0, select: false },
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
  },
  { timestamps: true },
);

userSchema.set('toJSON', {
  versionKey: false,
  transform: (doc, ret) => {
    if (doc.$locals.preview) ret.preview = true; // «Verla como profesional» (auth.middleware.js)
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.passwordHash;
    delete ret.tokenVersion;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.emailTokenHash;
    delete ret.emailTokenExpires;
    delete ret.category; // antes definía el precio por hora: ya no se usa, pero queda en la base
    return ret;
  },
});
