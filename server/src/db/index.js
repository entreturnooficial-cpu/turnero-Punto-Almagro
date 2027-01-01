import dns from 'node:dns';
import mongoose from 'mongoose';
import '../DAO/mongo/models/index.js'; // registra todos los modelos

mongoose.set('strictQuery', true);

/** DNS públicos para cuando el de la compu no resuelve los registros SRV de Atlas. */
const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8'];

/** Conecta a MongoDB. dbName (opcional) elige la base dentro del cluster. */
export async function connectDb(uri, dbName) {
  const options = { serverSelectionTimeoutMS: 10000, ...(dbName && { dbName }) };
  try {
    await mongoose.connect(uri, options);
  } catch (err) {
    // En algunas redes de Windows el DNS que ve Node (por ejemplo 127.0.0.1) no responde las
    // consultas SRV de mongodb+srv:// ("querySrv ECONNREFUSED"). Se reintenta una vez con DNS públicos.
    if (err?.syscall !== 'querySrv') throw err;
    dns.setServers(PUBLIC_DNS);
    await mongoose.connect(uri, options);
  }
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}

/**
 * Crea las colecciones e índices de todos los modelos registrados. Hace falta antes de usar
 * transacciones: MongoDB no deja crear colecciones o índices en medio de una.
 * Si un índice único no se puede crear porque en la base ya hay datos repetidos, queda en el registro y la API arranca
 * igual: sin él se pierde esa protección, pero sin la API no anda nada.
 */
export async function initModels(logger = console) {
  const init = (model) =>
    model.init().catch((err) => {
      if (err?.code !== 11000) throw err;
      logger.error({ err, model: model.modelName }, 'No se pudo crear un índice: hay datos repetidos');
    });
  await Promise.all(Object.values(mongoose.models).map(init));
}
