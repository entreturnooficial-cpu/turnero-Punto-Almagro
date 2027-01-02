import { z } from 'zod';
import { isValidDate } from '../utils/time.util.js';

/** Campos de validación compartidos. */
export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'El identificador no es válido.');
export const idParams = z.object({ id: objectId });
export const photoIdField = z.string().regex(/^[0-9a-f]{8}$/, 'Esa foto no existe.');

export const isoDate = z
  .string({ error: 'Falta la fecha.' })
  .refine(isValidDate, 'La fecha tiene que tener el formato AAAA-MM-DD.');

/** Un texto obligatorio. what: cómo se lo nombra en el error («tu nombre»). */
export const textField = (what, max = 120) =>
  z
    .string({ error: `Completá ${what}.` })
    .trim()
    .min(1, `Completá ${what}.`)
    .max(max, `Acortá ${what}: entran hasta ${max} letras.`);

/** Un teléfono: el que pone al registrarse, el que cambia desde «Tu cuenta» y el que corrige la administradora. */
export const phoneField = (what) =>
  textField(what, 40).refine(
    (v) => v.replace(/\D/g, '').length >= 8,
    'Revisá el teléfono: tiene que tener al menos 8 números.',
  );

/** Un mail, en minúsculas. wrong: qué decir si está mal. */
export const emailField = (wrong = 'Ingresá un mail válido.') =>
  z.string({ error: wrong }).trim().toLowerCase().max(200, wrong).pipe(z.email(wrong));

export const minute = z
  .number({ error: 'Ingresá una hora válida.' })
  .int()
  .min(0)
  .max(24 * 60)
  .refine((m) => m % 30 === 0, 'Usá horas en punto o y media.');

export const endAfterStart = {
  message: 'La hora de fin tiene que ser posterior a la de inicio.',
  path: ['end'],
};
