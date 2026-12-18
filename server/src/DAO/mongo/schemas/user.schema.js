import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';
import { ROLES, USER_STATUS } from '../../../utils/constants/user.constants.js';

export const userSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ROLES, default: 'tenant', index: true },
    // Cuenta de soporte de Entreturno (administración): no recibe los avisos de la administración
    // mientras haya otra administradora (la dueña). Si es la única, sí, para que no se pierda ninguno.
    support: { type: Boolean, default: false },
    status: { type: String, enum: USER_STATUS, default: 'pendiente', index: true },
    name: { type: String, required: true, trim: true },
    // Único por consultorio (índice de abajo): la misma persona puede tener cuenta en dos consultorios.
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    profession: { type: String, trim: true, default: '' },
    // Categoría (define el precio por hora) y datos para facturar
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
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

userSchema.plugin(siteScope);
userSchema.index({ site: 1, email: 1 }, { unique: true });

userSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.site;
    delete ret.passwordHash;
    delete ret.tokenVersion;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.emailTokenHash;
    delete ret.emailTokenExpires;
    if (ret.category && typeof ret.category === 'object' && ret.category._id) {
      ret.category = {
        id: String(ret.category._id),
        name: ret.category.name,
        pricePerHour: ret.category.pricePerHour,
      };
    } else if (ret.category) ret.category = String(ret.category);
    return ret;
  },
});
