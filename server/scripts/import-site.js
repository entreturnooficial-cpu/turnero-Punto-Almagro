/*
 * Alta de un consultorio desde un archivo (su dirección, ajustes, categorías, boxes, máquinas y quiénes lo
 * administran). Es para un consultorio nuevo: si la dirección ya es de alguno, no toca nada.
 *   npm run site:import -w server -- <archivo.json> [--sin-mail] [--clave]
 *
 * A cada administradora le llega el mail para elegir su contraseña (como "Olvidé mi contraseña").
 *   --sin-mail  no manda nada (después entran con "Olvidé mi contraseña").
 *   --clave     pregunta una contraseña y se la pone a todas: SOLO para probar en la compu.
 *
 * El archivo tiene datos de personas: no va al repositorio. La forma está en docs/varios-consultorios.md, con un
 * ejemplo en docs/alta-ejemplo.json.
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import fs from 'node:fs';
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { createLogger } from '../src/utils/logger.util.js';
import { connectDb, disconnectDb, initModels } from '../src/db/index.js';
import { createServices } from '../src/configs/services.config.js';
import { createSiteImportService } from '../src/services/site-import.service.js';
import { askSecret } from './ask.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Falta el archivo: npm run site:import -w server -- <archivo.json>');
  process.exit(1);
}
let data;
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
} catch (err) {
  console.error(`No se pudo leer ${file}: ${err.message}`);
  process.exit(1);
}

const env = loadEnv();
const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}

let password = null;
if (args.includes('--clave')) {
  if (env.isProd) {
    console.error(
      '--clave es solo para probar en la compu: en producción cada una elige su contraseña por mail.',
    );
    process.exit(1);
  }
  password = await askSecret('Contraseña para las administradoras (mínimo 8 caracteres): ');
  if (password.length < 8) {
    console.error('La contraseña es corta.');
    process.exit(1);
  }
}

await connectDb(env.MONGODB_URI, db.name);
await initModels();
console.log(`Base: ${db.name}`);
const services = createServices({ env, logger: createLogger(env) });
try {
  const done = await createSiteImportService(services).run(data, {
    send: !args.includes('--sin-mail') && !password,
    password,
  });
  console.log(`\nListo: ${done.site.name} quedó en ${done.url}`);
  console.log(`  ${done.categories} categorías, ${done.boxes} boxes, ${done.machines} máquinas.`);
  console.log(`  Administran: ${done.admins.join(', ')}`);
  console.log(
    password
      ? '  Entran con la contraseña que pusiste.'
      : '  Cada una elige su contraseña con el mail que le llegó (o con "Olvidé mi contraseña").',
  );
} catch (err) {
  console.error(`\n${err.message}`);
  process.exitCode = 1;
}
await disconnectDb();
