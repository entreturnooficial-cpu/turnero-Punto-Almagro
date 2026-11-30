import { z } from 'zod';

/** La administradora registra un saldo que le pagaron en persona (efectivo). */
export const balanceBody = z.object({ method: z.literal('efectivo').optional() }).strict();

export const simulateBody = z.object({ approve: z.boolean() }).strict();
