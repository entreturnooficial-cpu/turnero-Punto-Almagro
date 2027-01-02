import { z } from 'zod';
import { objectId } from './common.validation.js';

export const emailsQuery = z.object({ userId: objectId.optional() });

/** until: la hora del último que se le mostró. Uno que llegó después sigue sin leer. */
export const readBody = z.object({ until: z.coerce.date().optional() }).strict();
