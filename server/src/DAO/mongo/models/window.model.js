import mongoose from 'mongoose';
import { windowSchema } from '../schemas/window.schema.js';

export const Window = mongoose.models.Window || mongoose.model('Window', windowSchema);
