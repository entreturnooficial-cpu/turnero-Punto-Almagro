import { z } from 'zod';

export const brandingBody = z
  .object({
    // Vacío: el color de siempre.
    color: z.string().regex(/^(?:|#[0-9a-f]{6})$/i, 'Ese color no es válido.'),
  })
  .strict();
