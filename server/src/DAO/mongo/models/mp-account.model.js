import mongoose from 'mongoose';
import { mpAccountSchema, mpOAuthStateSchema } from '../schemas/mp-account.schema.js';

export const MpAccount = mongoose.models.MpAccount || mongoose.model('MpAccount', mpAccountSchema);
export const MpOAuthState =
  mongoose.models.MpOAuthState || mongoose.model('MpOAuthState', mpOAuthStateSchema);
