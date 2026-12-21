import { z } from 'zod';
import { isValidCuit, IVA_CONDITIONS } from '../utils/cuit.util.js';
import { USER_STATUS, ROLES } from '../utils/constants/user.constants.js';

export const listUsersQuery = z.object({
  status: z.enum(USER_STATUS).optional(),
  role: z.enum(ROLES).optional(),
});

export const userProfileBody = z
  .object({
    category: z.string().regex(/^[a-f0-9]{24}$/i, 'Elegí una categoría.'),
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
