import { z } from 'zod';

const text = (max) => z.string().trim().max(max);

/** Cómo se ve la página del consultorio: lo comparten el alta (signup.validation.js) y Ajustes. */
export const siteLook = {
  subtitle: text(60),
  theme: z
    .object({
      color: z.union([z.literal(''), z.string().regex(/^#[0-9a-f]{6}$/i, 'Ese color no es válido.')]),
      letter: z.enum(['moderna', 'clasica']),
    })
    .partial()
    .strict(),
  contact: z
    .object({ address: text(120), phone: text(40), instagram: text(60) })
    .partial()
    .strict(),
};

export const sitePatchBody = z
  .object({
    name: text(80).min(1, 'El consultorio tiene que tener un nombre.'),
    tagline: text(160),
    ...siteLook,
  })
  .partial()
  .strict();
