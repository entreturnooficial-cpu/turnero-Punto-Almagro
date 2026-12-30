import { z } from 'zod';
import { photoIdField } from './common.validation.js';

export const brandingBody = z
  .object({
    // Vacío: el color de siempre.
    color: z.string().regex(/^(?:|#[0-9a-f]{6})$/i, 'Ese color no es válido.'),
  })
  .strict();

export const coverParams = z.object({ photo: photoIdField });
export const coverBody = z
  .object({ title: z.string().trim().max(40, 'Lo que se ve en la foto: hasta 40 letras.') })
  .strict();
