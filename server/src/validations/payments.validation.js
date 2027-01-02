import { z } from 'zod';
import { objectId } from './common.validation.js';
import { MAX_BALANCES } from '../utils/constants/payment.constants.js';

/** La administradora registra un saldo que le pagaron en persona (efectivo). */
export const balanceBody = z.object({ method: z.literal('efectivo').optional() }).strict();

/** Varios que le pagaron juntos. amount: el saldo que se le mostró de ese turno; si ya no es ese, no se registra ninguno. */
export const balancesBody = z
  .object({
    items: z
      .array(
        z
          .object({ id: objectId, amount: z.number().positive('Ese turno no tiene saldo pendiente.') })
          .strict(),
        { error: 'Elegí al menos un turno.' },
      )
      .min(1, 'Elegí al menos un turno.')
      .max(MAX_BALANCES, `Se registran hasta ${MAX_BALANCES} turnos juntos: hacelo en dos veces.`)
      .refine(
        (list) => new Set(list.map((x) => x.id.toLowerCase())).size === list.length,
        'Hay turnos repetidos.',
      ),
  })
  .strict();

/** El mes que se mira en el historial de pagos: «2027-01». */
export const historyQuery = z.object({
  month: z
    .string({ error: 'Falta el mes.' })
    .regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'El mes tiene que tener el formato AAAA-MM.'),
});

export const simulateBody = z.object({ approve: z.boolean() }).strict();
