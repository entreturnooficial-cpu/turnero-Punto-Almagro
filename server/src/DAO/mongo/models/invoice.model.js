import mongoose from 'mongoose';
import { invoiceSchema, arcaTicketSchema, lockSchema } from '../schemas/invoice.schema.js';

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

export const Invoice = model('Invoice', invoiceSchema);
export const ArcaTicket = model('ArcaTicket', arcaTicketSchema);
export const Lock = model('Lock', lockSchema);
