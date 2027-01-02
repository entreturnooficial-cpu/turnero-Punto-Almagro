import { z } from 'zod';
import { isValidCuit, IVA_CONDITIONS } from '../utils/cuit.util.js';
import { USER_STATUS, ROLES } from '../utils/constants/user.constants.js';
import { phoneField } from './common.validation.js';

export const listUsersQuery = z.object({
  status: z.enum(USER_STATUS).optional(),
  role: z.enum(ROLES).optional(),
});

export const userProfileBody = z
  .object({
    // Ya no se usa ni se guarda: se acepta para que una pestaña abierta con la versión anterior pueda guardar igual.
    category: z.unknown(),
    // El precio por hora arreglado con ella; null = se saca el arreglo.
    agreedPrice: z
      .number({ error: 'Revisá el precio arreglado.' })
      .int('El precio arreglado va sin centavos.')
      .min(1, 'El precio arreglado tiene que ser de $1 o más.')
      .max(10_000_000, 'Revisá el precio arreglado.')
      .nullable(),
    phone: phoneField('el teléfono'),
    cuit: z
      .string()
      .trim()
      .refine(isValidCuit, 'Revisá la CUIT: son 11 números y el último tiene que coincidir.'),
    ivaCondition: z.enum(IVA_CONDITIONS, { error: 'Elegí la condición frente al IVA.' }),
    address: z.string().trim().min(1, 'Completá el domicilio fiscal.').max(200),
  })
  .partial()
  .strict();

export const userStatusBody = z.object({
  status: z.enum(['aprobado', 'rechazado', 'suspendido'], {
    error: 'El estado tiene que ser aprobado, rechazado o suspendido.',
  }),
});
