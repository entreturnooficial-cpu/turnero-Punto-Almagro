import { z } from 'zod';
import { objectId, isoDate, minute, endAfterStart } from './common.validation.js';

export const waitlistToggleBody = z
  .object({ boxId: objectId, date: isoDate, start: minute, end: minute })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);
