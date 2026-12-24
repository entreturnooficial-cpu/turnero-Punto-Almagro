import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';

/** Cómo tiene que ser la dirección de un consultorio: letras, números y guiones (de 2 a 40). */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])$/;

/** La carpeta del logo: vacía o /marcas/<algo> (solo letras, números y guiones; la sirve la página). */
export const BRAND_RE = /^(?:|\/marcas\/[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)$/;

/** Direcciones que no pueden ser de un consultorio (son de la empresa o de servicios). */
export const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'mail',
  'correo',
  'static',
  'cdn',
  'entreturno',
  'soporte',
  'ayuda',
  'demo-api',
  'agenda',
  'alta',
  'consultorio',
  'consultorios',
  'panel',
  'pagos',
  'yanina',
]);

/**
 * Un consultorio. Cada uno tiene su dirección (slug.entreturno.com.ar), su nombre, sus ajustes, su gente,
 * su agenda y su Mercado Pago; nada de eso se comparte. Es el único dato que no pertenece a un consultorio.
 *  - slug: la dirección vigente.
 *  - oldSlugs: las que tuvo antes. Siguen entrando y la página lleva a la vigente.
 *  - active: un consultorio dado de baja no abre ni corre tareas (sus datos se conservan).
 */
export const siteSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, match: SLUG_RE },
    oldSlugs: { type: [String], default: [], index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    // Lo que acompaña al nombre en la barra (por ejemplo «Consultorios y gabinetes»). Vacío: «Alquiler de boxes».
    subtitle: { type: String, trim: true, default: '', maxlength: 60 },
    // El lema: la frase grande de la pantalla de entrada. Vacío: una frase genérica.
    tagline: { type: String, trim: true, default: '', maxlength: 160 },
    // Las habilitaciones del lugar, que la página destaca en la entrada (por ejemplo «Consultorios y gabinetes
    // habilitados por el Gobierno de la Ciudad y el Ministerio de Salud.»). Vacío: no se muestra nada.
    accreditation: { type: String, trim: true, default: '', maxlength: 200 },
    // La carpeta pública con el logo del consultorio (por ejemplo /marcas/puntoalmagro), que tiene logo.png,
    // isotipo.png, favicon.png y apple-touch-icon.png. Vacío: la página usa la marca genérica.
    brand: { type: String, trim: true, default: '', maxlength: 80, match: BRAND_RE },
    // El color (vacío: el de fábrica) y la letra de los títulos.
    theme: {
      color: { type: String, default: '', match: /^(?:|#[0-9a-fA-F]{6})$/ },
      letter: { type: String, enum: ['moderna', 'clasica'], default: 'moderna' },
    },
    // La foto de la pantalla de entrada (services/cover.service.js). Vacío: el color.
    cover: {
      type: new mongoose.Schema({ key: String, mime: String }, { _id: false }),
      default: null,
    },
    // Dónde queda y cómo contactarlo: se ve en la pantalla de entrada.
    contact: {
      address: { type: String, trim: true, default: '', maxlength: 120 },
      phone: { type: String, trim: true, default: '', maxlength: 40 },
      instagram: { type: String, trim: true, default: '', maxlength: 60 },
    },
    // Hasta cuándo tiene cubierta la página, por la prueba o por lo que pagó (utils/plan.util.js). Sin plan, no se le cobra.
    plan: {
      type: new mongoose.Schema(
        {
          until: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
          paid: { type: Boolean, default: false },
          notices: { type: [String], default: [] }, // los avisos que ya salieron
        },
        { _id: false },
      ),
      default: null,
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
siteSchema.set('toJSON', jsonOptions());
