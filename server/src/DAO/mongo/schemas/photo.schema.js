import mongoose from 'mongoose';

/** Una foto guardada: el nombre de su archivo (services/photos.service.js) y de qué tipo es. extra: lo que suma cada uso. */
export const photoSchema = (extra) =>
  new mongoose.Schema({ key: String, mime: String, ...extra }, { _id: false });
