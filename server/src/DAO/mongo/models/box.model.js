import mongoose from 'mongoose';
import { boxSchema } from '../schemas/box.schema.js';

export const Box = mongoose.models.Box || mongoose.model('Box', boxSchema);
