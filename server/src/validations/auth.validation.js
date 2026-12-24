import { z } from 'zod';
import { isValidCuit, IVA_CONDITIONS } from '../utils/cuit.util.js';

const email = z
  .string({ error: 'Ingresá un mail válido.' })
  .trim()
  .toLowerCase()
  .max(200)
  .pipe(z.email('Ingresá un mail válido.'));
const password = z
  .string({ error: 'Ingresá una contraseña.' })
  .min(8, 'La contraseña tiene que tener al menos 8 caracteres.')
  .max(200, 'La contraseña es demasiado larga.');
const text = (label, max = 120) =>
  z
    .string({ error: `Completá ${label}.` })
    .trim()
    .min(1, `Completá ${label}.`)
    .max(max);

export const registerSchema = z.object({
  name: text('tu nombre'),
  email,
  password,
  phone: text('tu teléfono', 40),
  profession: text('tu profesión'),
  category: z
    .string()
    .regex(/^[a-f\d]{24}$/i)
    .optional(),
  cuit: z
    .string({ error: 'Completá tu CUIT.' })
    .trim()
    .refine(
      isValidCuit,
      'Revisá la CUIT: son 11 números y el último tiene que coincidir (está en tu constancia).',
    ),
  ivaCondition: z.enum(IVA_CONDITIONS, { error: 'Elegí tu condición frente al IVA.' }),
  acceptPrivacy: z.literal(true, { error: 'Para pedir acceso, leé y aceptá el aviso de datos personales.' }),
  privacyVersion: z.number().int().min(1),
});

export const confirmSchema = z.object({ token: z.string().min(20, 'El link no es válido.').max(200) });
export const resendSchema = z.object({ email });
export const privacyAcceptSchema = z
  .object({ version: z.number().int().min(1), hash: z.string().length(64) })
  .strict();

export const loginSchema = z.object({
  email,
  password: z.string({ error: 'Ingresá tu contraseña.' }).min(1, 'Ingresá tu contraseña.').max(200),
});

export const passSchema = z.object({ pass: z.string().min(20, 'El link no es válido.').max(1000) });

export const forgotSchema = z.object({ email });

export const resetSchema = z.object({
  token: z.string().min(20, 'El link no es válido.').max(200),
  password,
});
