import { z } from 'zod';

const boxBody = z
  .object({
    name: z.string({ error: 'Poné un nombre al box.' }).trim().min(1, 'Poné un nombre al box.').max(60),
    desc: z.string().trim().max(1000),
    order: z.number().int().min(0).max(1000),
    active: z.boolean(),
  })
  .strict();

export const createBoxBody = boxBody.partial({ desc: true, order: true, active: true });
export const updateBoxBody = boxBody.partial();
