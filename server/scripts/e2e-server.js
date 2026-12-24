/*
 * API aislada para los tests end-to-end (playwright.config.js la levanta sola).
 *   node server/scripts/e2e-server.js
 *
 * - MongoDB en memoria (replica set de un nodo, como en server/test): nunca toca Atlas.
 * - No lee server/.env: arma la configuración acá, sin Mercado Pago (pagos simulados en
 *   /pago/simulado), sin Resend (los mails solo quedan registrados) y sin R2 (los archivos
 *   van a una carpeta temporal que se vacía en cada corrida).
 * - Carga los datos de ejemplo (seed) relativos a hoy.
 * - Suma /__e2e/day: reparte días futuros sin datos, uno distinto por pedido, para que cada test
 *   tenga una agenda propia aunque corran en paralelo o se repitan (--repeat-each).
 *   /__e2e/day?week=1 reparte una semana entera (devuelve el lunes).
 *
 * Variables opcionales: E2E_API_PORT (4100), E2E_CLIENT_URL (http://localhost:5180), E2E_SITE_URL (cómo se
 * escribe la dirección de cada consultorio, con {slug}) y E2E_SITE_FILES (archivos de alta de consultorios,
 * separados por punto y coma: quedan en <dirección>.localhost con la misma contraseña de prueba). Las dos
 * últimas las usa "npm run demo" para mostrar la página en la compu.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import pino from 'pino';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { loadEnv } from '../src/configs/app.config.js';
import { connectDb, disconnectDb, initModels } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { createServices } from '../src/configs/services.config.js';
import { createStorage } from '../src/adapters/storage.adapter.js';
import { seedDatabase } from '../src/seed/seed-database.js';
import { DEFAULT_SETTINGS } from '../src/utils/constants/settings.constants.js';
import { isOpenDay } from '../src/utils/holidays.util.js';
import { addDays, localNow, weekday } from '../src/utils/time.util.js';
import { createSitesService } from '../src/services/sites.service.js';
import { setDefaultSite } from '../src/utils/site-context.util.js';
import { createSiteImportService } from '../src/services/site-import.service.js';

// Cada advertencia de Node/Mongoose se muestra una sola vez (si no, inunda la salida de Playwright).
const seenWarnings = new Set();
process.removeAllListeners('warning');
process.on('warning', (w) => {
  const key = `${w.name}: ${w.message}`;
  if (!seenWarnings.has(key)) {
    seenWarnings.add(key);
    console.warn(`[e2e] ${key}`);
  }
});

const PORT = Number(process.env.E2E_API_PORT ?? 4100);
const CLIENT_URL = process.env.E2E_CLIENT_URL ?? 'http://localhost:5180';
const SEED_PASSWORD = 'demo1234';

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
// Carpeta fija que se vacía al arrancar: en Windows Playwright corta el proceso de golpe y el
// apagado prolijo (que la borra) no siempre llega a correr.
const uploadsDir = path.join(os.tmpdir(), 'onzari-e2e-uploads');
fs.rmSync(uploadsDir, { recursive: true, force: true });
fs.mkdirSync(uploadsDir, { recursive: true });

// Configuración explícita: no se mezcla con lo que haya en process.env (ni claves reales).
const env = loadEnv({
  NODE_ENV: 'test', // límite de intentos de login alto: los tests ingresan muchas veces
  PORT: String(PORT),
  MONGODB_URI: replSet.getUri('turnero-e2e'),
  JWT_SECRET: 'secreto-de-prueba-e2e-con-mas-de-treinta-y-dos-caracteres',
  CLIENT_URL,
  DEFAULT_SITE: 'demo', // el consultorio de las direcciones que no nombran a ninguno (localhost)
  ...(process.env.E2E_SITE_URL && { SITE_URL: process.env.E2E_SITE_URL }),
});
// Con NODE_ENV=test el logger de la app es mudo: acá se ven los avisos y errores.
const logger = pino({ level: process.env.E2E_LOG_LEVEL ?? 'warn' });

await connectDb(env.MONGODB_URI);
await initModels();
// Todo corre en un consultorio de ejemplo.
setDefaultSite(
  await createSitesService({ env, logger }).create({
    slug: 'demo',
    name: 'Consultorio de ejemplo',
    subtitle: 'Alquiler de boxes',
  }),
);
const { week } = await seedDatabase({ password: SEED_PASSWORD });

const services = createServices({
  env,
  logger,
  storage: createStorage(env, { localDir: uploadsDir }),
  mp: null,
});
const app = createApp({ env, logger, services });
// Los días de prueba se reparten varias semanas adelante: que se puedan reservar todos.
await services.settingsService.update({ bookingWeeksAhead: 52 });
// Consultorios de más, desde sus archivos de alta: para verlos andando en la compu.
for (const file of (process.env.E2E_SITE_FILES ?? '').split(';').filter(Boolean)) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const done = await createSiteImportService(services).run(data, { send: false, password: SEED_PASSWORD });
  console.log(`[e2e] ${done.site.name}: ${done.url} · entra ${done.admins.join(', ')} con ${SEED_PASSWORD}`);
}

/*
 * Días libres para los tests: desde 3 semanas después del lunes de esta semana (el seed llega
 * hasta d(17)), salteando los días cerrados y los feriados. El contador vive en este proceso, así que es único
 * para toda la corrida (todos los workers y repeticiones).
 */
let cursor = addDays(week, 21);
function nextFreeDay() {
  while (!isOpenDay(DEFAULT_SETTINGS, cursor)) cursor = addDays(cursor, 1);
  const day = cursor;
  cursor = addDays(cursor, 1);
  return day;
}
/** Una semana entera sin usar ni feriados (para la vista semanal): devuelve su lunes. */
function nextFreeWeek() {
  const allOpen = () => [0, 1, 2, 3, 4, 5].every((i) => isOpenDay(DEFAULT_SETTINGS, addDays(cursor, i)));
  while (weekday(cursor) !== 1 || !allOpen()) cursor = addDays(cursor, 1);
  const monday = cursor;
  cursor = addDays(cursor, 7);
  return monday;
}

const outer = express();
outer.get('/__e2e/day', (req, res) =>
  res.json({ date: req.query.week ? nextFreeWeek() : nextFreeDay(), today: localNow().date }),
);
outer.get('/__e2e/health', (_req, res) => res.json({ ok: true, week }));
outer.use(app);

const server = outer.listen(PORT, () => {
  console.log(`[e2e] API en http://localhost:${PORT} · Mongo en memoria · uploads en ${uploadsDir}`);
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  server.close();
  await disconnectDb().catch(() => {});
  await replSet.stop().catch(() => {});
  fs.rmSync(uploadsDir, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
