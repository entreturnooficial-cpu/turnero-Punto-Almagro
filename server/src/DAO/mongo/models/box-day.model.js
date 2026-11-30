import mongoose from 'mongoose';
import { boxDaySchema } from '../schemas/box-day.schema.js';

export const BoxDay = mongoose.models.BoxDay || mongoose.model('BoxDay', boxDaySchema);
