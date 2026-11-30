import mongoose from 'mongoose';
import { settingsSchema } from '../schemas/settings.schema.js';

export const Settings = mongoose.models.Settings || mongoose.model('Settings', settingsSchema);
