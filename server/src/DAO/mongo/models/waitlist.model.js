import mongoose from 'mongoose';
import { waitlistSchema } from '../schemas/waitlist.schema.js';

export const WaitlistEntry = mongoose.models.WaitlistEntry || mongoose.model('WaitlistEntry', waitlistSchema);
