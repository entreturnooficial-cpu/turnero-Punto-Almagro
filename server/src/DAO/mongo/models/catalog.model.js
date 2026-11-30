import mongoose from 'mongoose';
import {
  categorySchema,
  machineSchema,
  termsVersionSchema,
  consentSchema,
  refundSchema,
} from '../schemas/catalog.schema.js';

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

export const Category = model('Category', categorySchema);
export const Machine = model('Machine', machineSchema);
export const TermsVersion = model('TermsVersion', termsVersionSchema);
export const Consent = model('Consent', consentSchema);
export const Refund = model('Refund', refundSchema);
