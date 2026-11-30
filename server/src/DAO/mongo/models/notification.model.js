import mongoose from 'mongoose';
import { notificationSchema } from '../schemas/notification.schema.js';

export const Notification =
  mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
