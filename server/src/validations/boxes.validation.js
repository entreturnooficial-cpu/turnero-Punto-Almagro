import { z } from 'zod';

const boxBody = z
  .object({
    name: z
      .string({ error: 'Poné un nombre al consultorio.' })
      .trim()
      .min(1, 'Poné un nombre al consultorio.')
      .max(60, 'Acortá el nombre del consultorio: entran hasta 60 letras.'),
    desc: z.string().trim().max(1000, 'Acortá lo que tiene el consultorio: entran hasta 1.000 letras.'),
    ideal: z.string().trim().max(200, 'Acortá para qué es ideal: entran hasta 200 letras.'),
    pricePerHour: z
      .number({ error: 'Poné el precio por hora del consultorio.' })
      .int('El precio por hora del consultorio va sin centavos.')
      .min(1, 'El precio por hora del consultorio tiene que ser de $1 o más.')
      .max(10_000_000, 'Revisá el precio por hora del consultorio.'),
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
