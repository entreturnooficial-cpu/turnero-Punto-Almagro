import mongoose from 'mongoose';
import { reservationSchema } from '../schemas/reservation.schema.js';

export const Reservation = mongoose.models.Reservation || mongoose.model('Reservation', reservationSchema);
