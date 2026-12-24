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

userSchema.plugin(siteScope);
userSchema.index({ site: 1, email: 1 }, { unique: true });

userSchema.set('toJSON', {
  versionKey: false,
  transform: (doc, ret) => {
    if (doc.$locals?.preview) ret.preview = true; // «Verla como profesional» (auth.middleware.js)
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.site;
    delete ret.passwordHash;
    delete ret.tokenVersion;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.emailTokenHash;
    delete ret.emailTokenExpires;
    // Poblada (lista de profesionales) ya pasó por el toJSON de la categoría y trae `id` en vez de `_id`.
    const categoryId = ret.category?._id ?? ret.category?.id;
    if (categoryId) {
      ret.category = {
        id: String(categoryId),
        name: ret.category.name,
        pricePerHour: ret.category.pricePerHour,
      };
    } else if (ret.category) ret.category = String(ret.category);
    return ret;
  },
});
