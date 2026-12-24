import mongoose from 'mongoose';
import { siteSchema } from '../schemas/site.schema.js';

export const Site = mongoose.models.Site || mongoose.model('Site', siteSchema);
