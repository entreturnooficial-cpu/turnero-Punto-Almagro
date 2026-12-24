/*
 * El sistema entero en la compu, para probar el alta y los paneles: npm run local
 *
 * - MongoDB en memoria: no se conecta a ninguna base de verdad ni lee server/.env. Cada vez que arranca, empieza de cero.
 * - ARCA simulado: deja probar la conexión y facturar, pero nada vale ni sale de la compu.
 * - Mercado Pago simulado y mails que no salen: se ven acá abajo, enteros.
 * - El alta queda en http://localhost:5210/alta, y cada consultorio en http://su-direccion.localhost:5210
 *   (se cambian con PAGINA_PUERTO y API_PUERTO). Con --abrir, abre el alta en el navegador.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import pino from 'pino';
import { crearArcaSimulado } from '../test/support/arca-simulado.js';
import { createStorage } from '../src/adapters/storage.adapter.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/configs/app.config.js';
import { createServices } from '../src/configs/services.config.js';
import { connectDb, disconnectDb, initModels } from '../src/db/index.js';
import { startJobs } from '../src/jobs/index.js';

const API = Number(process.env.API_PUERTO ?? 4210);
const PAGE = Number(process.env.PAGINA_PUERTO ?? 5210);

const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'consultorios-'));
const env = loadEnv({
  NODE_ENV: 'development',
  PORT: String(API),
  MONGODB_URI: mongo.getUri('consultorios-dev'),
  JWT_SECRET: randomBytes(48).toString('base64url'),
  CLIENT_URL: `http://localhost:${PAGE}`,
  SITE_URL: `http://{slug}.localhost:${PAGE}`,
  SIGNUP_OWNER: 'socios@ejemplo.com',
  ARCA_MODE: 'prueba',
  ARCA_TEST_CUIT: '20123456786',
});
const logger = pino({ level: process.env.LOG ?? 'warn' });
const mailer = {
  provider: 'consola',
  async send({ to, subject, text }) {
    console.log(`\n  Mail para ${to}: ${subject}\n\n${text.replace(/^/gm, '    ')}\n`);
    return { provider: 'consola', ok: true };
  },
};
await connectDb(env.MONGODB_URI);
await initModels();
const services = createServices({
  env,
  logger,
  mailer,
  storage: createStorage(env, { localDir: uploads }),
  mp: null,
  arca: {
    fetchFn: crearArcaSimulado({ puntosDeVenta: [1, 2, 3, 4, 5] }).fetchFn,
    firmar: () => 'U0lNVUxBRE8=',
    representative: '30000000007',
  },
});
const stopJobs = startJobs({ ...services, logger });
const api = createApp({ env, logger, services }).listen(API);

process.env.VITE_API_PROXY = `http://localhost:${API}`;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client');
const { createServer } = await import('vite');
const vite = await createServer({
  root,
  configFile: path.join(root, 'vite.config.js'),
  server: { port: PAGE, strictPort: true, open: process.argv.includes('--abrir') && '/alta' },
});
await vite.listen();

console.log(`
  Consultorios en la compu

  Crear una página:  ${env.CLIENT_URL}/alta
  Entrar:            ${env.CLIENT_URL}/alta/entrar

  Se apaga con Ctrl+C. No guarda nada y no manda ningún mail de verdad.
`);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  stopJobs();
  await vite.close().catch(() => {});
  api.close();
  await disconnectDb().catch(() => {});
  await mongo.stop().catch(() => {});
  fs.rmSync(uploads, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
