import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import mongoose from 'mongoose';
import { loadEnv } from '../src/configs/app.config.js';
import { createLogger } from '../src/utils/logger.util.js';
import { createApp } from '../src/app.js';
import { createServices } from '../src/configs/services.config.js';
import { seedDatabase } from '../src/seed/seed-database.js';
import { createStorage } from '../src/adapters/storage.adapter.js';

export const SEED_PASSWORD = 'demo1234';

/**
 * El consultorio en el que corren las pruebas (setup.js lo crea antes de cada una). Las que prueban que dos
 * consultorios no se mezclan crean otro y le hablan con la cabecera X-Site-Host.
 */
export const DEFAULT_SITE = {
  _id: new mongoose.Types.ObjectId('64b000000000000000000001'),
  slug: 'demo',
  name: 'Consultorio de ejemplo',
  tagline: '',
  active: true,
};

export function testEnv(overrides = {}) {
  return loadEnv({
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://ignorada-en-tests',
    JWT_SECRET: 'secreto-de-prueba-con-mas-de-treinta-y-dos-caracteres',
    CLIENT_URL: 'http://localhost:5173',
    DEFAULT_SITE: DEFAULT_SITE.slug,
    ...overrides,
  });
}

/** Mailer falso: guarda los mails en memoria para poder revisarlos. */
export function fakeMailer() {
  const sent = [];
  return {
    provider: 'consola',
    sent,
    async send(mail) {
      sent.push(mail);
      return { provider: 'consola', ok: true };
    },
    to: (email) => sent.filter((m) => m.to === email),
  };
}

/** Instante fijo para los tests: miércoles 25/11/2026 a las 10:00 de Argentina. Semana del lunes 23. */
export const FIXED_NOW = new Date('2026-11-25T13:00:00Z');

/** Carpetas temporales de archivos que crean los tests; setup.js las borra al terminar. */
const uploadDirs = [];
export function removeUploadDirs() {
  for (const dir of uploadDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * App de prueba con mailer falso. options.now fija el reloj (por defecto FIXED_NOW);
 * ctx.setNow(fecha) lo mueve durante un test.
 */
export function makeApp(overrides, options = {}) {
  const env = testEnv(overrides);
  const logger = createLogger(env);
  const mailer = fakeMailer();
  let now = options.now ?? FIXED_NOW;
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onzari-test-'));
  uploadDirs.push(uploadsDir);
  const storage = createStorage(env, { localDir: uploadsDir });
  // Por defecto, Mercado Pago fijo (options.mp, o null = simulado). Con options.mpOAuth se prueba la cuenta conectada.
  const mpDeps = options.mpOAuth
    ? { mpOAuth: options.mpOAuth, mpFactory: options.mpFactory }
    : { mp: options.mp ?? null };
  const services = createServices({
    env,
    logger,
    mailer,
    clock: () => now,
    storage,
    ...mpDeps,
    ...(options.arca && { arca: options.arca }),
    ...(options.agendaFetch && { agendaFetch: options.agendaFetch }),
  });
  return {
    app: createApp({ env, logger, services }),
    env,
    mailer,
    services,
    uploadsDir,
    setNow: (d) => (now = d),
  };
}

/** Cliente supertest que guarda las cookies entre peticiones (como un navegador). */
export function agent(app) {
  return request.agent(app);
}

export const seed = (now = FIXED_NOW) => seedDatabase({ password: SEED_PASSWORD, now });

/** Devuelve un agente ya logueado con uno de los usuarios de ejemplo (yanina, laura, carolina...). */
export async function loginAs(app, who) {
  const a = request.agent(app);
  const res = await a.post('/api/auth/login').send({ email: `${who}@demo.com`, password: SEED_PASSWORD });
  if (res.status !== 200)
    throw new Error(`No se pudo loguear ${who}: ${res.status} ${JSON.stringify(res.body)}`);
  return a;
}
