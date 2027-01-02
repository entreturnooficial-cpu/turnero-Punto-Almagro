import { z } from 'zod';
import { isValidCuit, IVA_CONDITIONS } from '../utils/cuit.util.js';
import { emailField, phoneField, textField } from './common.validation.js';

const email = emailField();
const password = z
  .string({ error: 'Ingresá una contraseña.' })
  .min(8, 'La contraseña tiene que tener al menos 8 caracteres.')
  .max(200, 'La contraseña es demasiado larga.');

export const registerSchema = z.object({
  name: textField('tu nombre'),
  email,
  password,
  phone: phoneField('tu teléfono'),
  profession: textField('tu profesión'),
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

export const forgotSchema = z.object({ email });

export const resetSchema = z.object({
  token: z.string().min(20, 'El link no es válido.').max(200),
  password,
});

/** Lo que cada profesional puede cambiar de su cuenta. El domicilio, una vez cargado, no se puede vaciar: va en la factura. */
export const profileSchema = z
  .object({ phone: phoneField('tu teléfono'), address: textField('tu domicilio fiscal', 200) })
  .partial()
  .strict();

export const changePasswordSchema = z
  .object({
    current: z
      .string({ error: 'Ingresá tu contraseña actual.' })
      .min(1, 'Ingresá tu contraseña actual.')
      .max(200),
    password,
  })
  .strict();
