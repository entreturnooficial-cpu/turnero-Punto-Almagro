import { z } from 'zod';
import { objectId, isoDate, minute, endAfterStart } from './common.validation.js';

export const waitlistToggleBody = z
  .object({
    boxId: objectId,
    date: isoDate,
    start: minute,
    end: minute,
    // Lo que se pide, anotarse o salir. Las páginas de antes no lo mandan: ahí cambia lo que haya.
    on: z.boolean().optional(),
    // De cuáles: ese horario (también si no lo dice), o todos los de ese día o esa semana.
    scope: z.enum(['turno', 'dia', 'semana']).optional(),
  })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);
