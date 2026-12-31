import { z } from 'zod';

const boxBody = z
  .object({
    name: z
      .string({ error: 'Poné un nombre al consultorio.' })
      .trim()
      .min(1, 'Poné un nombre al consultorio.')
      .max(60),
    desc: z.string().trim().max(1000),
    ideal: z.string().trim().max(200),
    // null = sin precio propio: se cobra el de la categoría de cada profesional.
    pricePerHour: z
      .number({ error: 'Revisá el precio por hora del consultorio.' })
      .int('El precio por hora del consultorio va sin centavos.')
      .min(0, 'Revisá el precio por hora del consultorio.')
      .max(10_000_000, 'Revisá el precio por hora del consultorio.')
      .nullable(),
    order: z.number().int().min(0).max(1000),
    active: z.boolean(),
  })
  .strict();

export const createBoxBody = boxBody.partial({
  desc: true,
  ideal: true,
  pricePerHour: true,
  order: true,
  active: true,
});
export const updateBoxBody = boxBody.partial();
