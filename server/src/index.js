import { loadEnv, productionWarnings } from './configs/app.config.js';
import { createLogger } from './utils/logger.util.js';
import { connectDb, disconnectDb, initModels } from './db/index.js';
import { createApp } from './app.js';
import { createServices } from './configs/services.config.js';
import { startJobs } from './jobs/index.js';
import { resolveDatabase } from './utils/database-name.util.js';

let env;
try {
  env = loadEnv();
} catch (err) {
  console.error(err.message);
  console.error('\nRevisá server/.env (podés partir de server/.env.example).');
  process.exit(1);
}

const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}

const logger = createLogger(env);
try {
  await connectDb(env.MONGODB_URI, db.name);
} catch (err) {
  console.error(`No se pudo conectar a MongoDB (${err.name}).`);
  console.error(
    'Si usás Atlas, revisá que tu IP esté autorizada en Security → Network Access y que el usuario y la contraseña de MONGODB_URI sean correctos.',
  );
  process.exit(1);
}
logger.info(`Base de datos conectada: ${db.name}`);
const modo = (on, real, local) => (on ? real : local);
logger.info(
  `Pagos: ${env.features.mpOAuth ? 'Mercado Pago (la cuenta que conecte la administradora)' : modo(env.features.mercadoPago, 'Mercado Pago (cuenta fija del servidor)', 'simulados')} · Archivos: ${modo(env.features.r2, 'R2', 'disco local')} · Mails: ${modo(env.features.resend, 'Resend', 'consola')}`,
);
if (env.isProd) {
  const faltan = productionWarnings(env);
  if (faltan.length) logger.warn(`Para trabajar de verdad falta configurar:\n  - ${faltan.join('\n  - ')}`);
  else logger.info('Producción: está todo configurado.');
}

const services = createServices({ env, logger });
const app = createApp({ env, logger, services });
await initModels();
const stopJobs = startJobs({ ...services, logger });
const server = app.listen(env.PORT, () => logger.info(`API escuchando en http://localhost:${env.PORT}`));

async function shutdown(signal) {
  logger.info(`${signal}: cerrando`);
  stopJobs();
  server.close();
  await disconnectDb();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
