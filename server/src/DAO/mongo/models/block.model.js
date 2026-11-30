import mongoose from 'mongoose';
import { blockSchema } from '../schemas/block.schema.js';

export const Block = mongoose.models.Block || mongoose.model('Block', blockSchema);
