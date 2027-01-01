/*
 * API aislada para los tests end-to-end (playwright.config.js la levanta sola).
 *   node server/scripts/e2e-server.js
 *
 * - MongoDB en memoria (replica set de un nodo, como en server/test): nunca toca Atlas.
 * - No lee server/.env: arma la configuración acá, sin Mercado Pago (pagos simulados en
 *   /pago/simulado), sin Resend (los mails solo quedan registrados) y sin R2 (los comprobantes
 *   van a una carpeta temporal que se vacía en cada corrida).
 * - Carga los datos de ejemplo (seed) relativos a hoy.
 * - Suma /__e2e/day: reparte días futuros sin datos, uno distinto por pedido, para que cada test
 *   tenga una agenda propia aunque corran en paralelo o se repitan (--repeat-each).
 *   /__e2e/day?week=1 reparte una semana entera (devuelve el lunes).
 * - /__e2e/mails?to=… da los mails que le llegaron a alguien, con sus links.
 *
 * Variables opcionales: E2E_API_PORT (4100), E2E_CLIENT_URL (http://localhost:5180).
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
});
// Con NODE_ENV=test el logger de la app es mudo: acá se ven los avisos y errores.
const logger = pino({ level: process.env.E2E_LOG_LEVEL ?? 'warn' });

await connectDb(env.MONGODB_URI);
await initModels();
const { week } = await seedDatabase({ password: SEED_PASSWORD });

// Los mails quedan acá, enteros: en «Mails enviados» el link para entrar a una cuenta va tapado.
const mails = [];
const mailer = {
  provider: 'consola',
  async send({ to, subject, text }) {
    mails.push({ to, subject, text });
    return { provider: 'consola', ok: true };
  },
};
const services = createServices({
  mailer,
  env,
  logger,
  storage: createStorage(env, { localDir: uploadsDir }),
  mp: null,
});
const app = createApp({ env, logger, services });
// Los días de prueba se reparten varias semanas adelante: que se puedan reservar todos.
await services.settingsService.update({ bookingWeeksAhead: 52 });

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
outer.get('/__e2e/mails', (req, res) => res.json(mails.filter((m) => m.to === req.query.to)));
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
