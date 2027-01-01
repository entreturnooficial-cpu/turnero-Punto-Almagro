import { z } from 'zod';
import { objectId, isoDate, minute } from './common.validation.js';

export const agendaRangeQuery = z.object({ from: isoDate, to: isoDate });
export const windowBody = z.object({ boxId: objectId, date: isoDate, start: minute, end: minute }).strict();
export const blockBody = z
  .object({
    boxId: objectId.optional(),
    boxIds: z.array(objectId).min(1, 'Elegí al menos un consultorio.').max(20).optional(),
    date: isoDate,
    start: minute,
    end: minute,
    note: z.string().trim().max(200).optional(),
    weekly: z.boolean().optional(),
    exceptions: z.array(isoDate).max(1000).optional(), // los días que ya había liberado, al deshacer que lo quitó
  })
  .strict()
  .refine((b) => b.boxId || b.boxIds?.length, { message: 'Elegí al menos un consultorio.' });
export const blockDayBody = z.object({ date: isoDate }).strict();
export const undoQuery = z.object({
  undo: z.enum(['true', 'false']).optional(),
  scope: z.enum(['day', 'all']).optional(),
  date: isoDate.optional(),
});
