import mongoose from 'mongoose';
import { emailLogSchema } from '../schemas/email-log.schema.js';

export const EmailLog = mongoose.models.EmailLog || mongoose.model('EmailLog', emailLogSchema);
