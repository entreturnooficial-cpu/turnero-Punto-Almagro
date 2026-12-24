import { z } from 'zod';
import { settingsPatchBody } from './settings.validation.js';
import { siteLook } from './site.validation.js';
import { loginSchema, forgotSchema, resetSchema } from './auth.validation.js';

const text = (max) => z.string().trim().max(max);
const price = z.number({ error: 'Revisá los precios por hora.' }).int().min(0).max(10_000_000);
const slug = z.string().trim().toLowerCase().min(1).max(60);

export const addressQuery = z.object({ slug });
export const accessBody = loginSchema;
export const forgotBody = forgotSchema;

/**
 * Lo que armó en la página de prueba de entreturno.com.ar (public/ejemplos/alquiler/js/crear.js). Viene del navegador, así que se
 * revisa todo: solo entra lo que está acá, con los mismos límites que tiene en Ajustes.
 */
const setup = z
  .object({
    ...siteLook,
    // La foto de la entrada, achicada en el navegador.
    cover: z
      .string()
      .max(900_000, 'La foto de la entrada es muy grande: subila después, en Ajustes.')
      .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'Esa foto no se puede usar.'),
    settings: settingsPatchBody
      .pick({
        slotHours: true,
        openMin: true,
        closeMin: true,
        openDays: true,
        closedDates: true,
        payChoice: true,
        depositPct: true,
        cancelDays: true,
        lateRefundPct: true,
        terms: true,
        billing: true,
      })
      .strict(),
    boxes: z
      .array(z.object({ name: text(60).min(1), desc: text(1000).default(''), pricePerHour: price }).strict())
      .max(30, 'Son demasiados boxes.'),
    machines: z
      .array(z.object({ name: text(60).min(1), pricePerHour: price }).strict())
      .max(60, 'Son demasiadas máquinas.'),
  })
  .partial()
  .strict()
  .refine(({ settings: s = {} }) => (s.openMin ?? 480) + (s.slotHours ?? 4) * 60 <= (s.closeMin ?? 1200), {
    message: 'Entre que abre y cierra no entra ni un turno: corregilo y volvé a probar.',
  });

export const trialBody = z.object({
  slug,
  exact: z.boolean().default(false),
  name: text(120).min(1, 'Escribí tu nombre.'),
  business: text(80).min(1, 'Escribí el nombre del consultorio.'),
  phone: text(40).refine(
    (v) => v.replace(/\D/g, '').length >= 8,
    'Escribí tu teléfono con la característica.',
  ),
  email: loginSchema.shape.email,
  password: resetSchema.shape.password,
  setup: setup.default({}),
  // No se ve en la página: solo lo completan los robots.
  website: z.string().max(500).optional(),
});
