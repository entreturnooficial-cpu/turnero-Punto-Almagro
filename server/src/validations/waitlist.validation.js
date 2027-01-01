import { z } from 'zod';
import { objectId, isoDate, minute, endAfterStart } from './common.validation.js';

export const waitlistToggleBody = z
  // on: lo que se pide, anotarse o salir. Las páginas de antes no lo mandan: ahí cambia lo que haya.
  .object({ boxId: objectId, date: isoDate, start: minute, end: minute, on: z.boolean().optional() })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);
