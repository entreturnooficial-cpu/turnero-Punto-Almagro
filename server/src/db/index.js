import mongoose from 'mongoose';
import '../DAO/mongo/models/index.js'; // registra todos los modelos

mongoose.set('strictQuery', true);

/** Conecta a MongoDB. dbName (opcional) elige la base dentro del cluster. */
export async function connectDb(uri, dbName) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, ...(dbName && { dbName }) });
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}

/**
 * Crea las colecciones e índices de todos los modelos registrados. Hace falta antes de usar
 * transacciones: MongoDB no deja crear colecciones o índices en medio de una.
 */
export async function initModels() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}
