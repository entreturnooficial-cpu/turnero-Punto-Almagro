import { z } from 'zod';
import { isValidDate } from '../utils/time.util.js';

/** Campos de validación compartidos. */
export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'El identificador no es válido.');
export const idParams = z.object({ id: objectId });
export const photoIdField = z.string().regex(/^[0-9a-f]{8}$/, 'Esa foto no existe.');

export const isoDate = z
  .string({ error: 'Falta la fecha.' })
  .refine(isValidDate, 'La fecha tiene que tener el formato AAAA-MM-DD.');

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
