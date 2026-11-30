import mongoose from 'mongoose';
import { checkoutSchema } from '../schemas/checkout.schema.js';

export const Checkout = mongoose.models.Checkout || mongoose.model('Checkout', checkoutSchema);
