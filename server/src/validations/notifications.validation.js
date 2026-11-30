import { z } from 'zod';
import { objectId } from './common.validation.js';

export const emailsQuery = z.object({ userId: objectId.optional() });
