/*
 * Pasa la base de UN consultorio (la de antes de que hubiera consultorios) a la de varios: crea el consultorio
 * con los datos del archivo y le asigna todo lo que no tiene consultorio. No borra ni cambia datos.
 *   npm run site:migrate -w server -- sites/puntoalmagro.json        (muestra lo que va a hacer y pregunta)
 *   npm run site:migrate -w server -- sites/puntoalmagro.json --si   (sin preguntar)
 * Se puede correr las veces que haga falta: la segunda vez no cambia nada (o marca lo que la versión vieja haya
 * escrito mientras se publicaba). Si ya hay otros consultorios, no hace nada y termina con error: por eso se
 * corre a mano al publicar esta versión, y no como paso fijo de cada publicación.
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import fs from 'node:fs';
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { createSitesService } from '../src/services/sites.service.js';
import { countSiteData, migrateToSites } from '../src/services/site-migration.service.js';
import { ask } from './ask.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Falta el archivo del consultorio: npm run site:migrate -w server -- sites/<dirección>.json');
  process.exit(1);
}
let wanted;
try {
  wanted = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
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
await connectDb(env.MONGODB_URI, db.name);
console.log(`Base: ${db.name}`);

const { total, withoutSite } = await countSiteData();
const pending = Object.entries(withoutSite).filter(([, n]) => n > 0);
console.log(`Consultorio: ${wanted.name} (${wanted.slug})`);
console.log(
  pending.length
    ? `Datos sin consultorio que pasan a ser de ${wanted.name}:\n${pending.map(([k, n]) => `  ${k}: ${n} de ${total[k]}`).join('\n')}`
    : 'No hay datos sin consultorio.',
);

if (!args.includes('--si')) {
  const ok = /^s/i.test(await ask('¿Sigo? No se borra ni se cambia ningún dato. (s/N): '));
  if (!ok) {
    console.log('No se hizo nada.');
    await disconnectDb();
    process.exit(0);
  }
}

try {
  const sitesService = createSitesService({ env, logger: console });
  const r = await migrateToSites({ sitesService, site: wanted });
  console.log(
    `\nListo: ${r.site.name} · ${sitesService.urlOf(r.site)}${r.created ? ' (consultorio nuevo)' : ''}`,
  );
  const marked = Object.entries(r.marked);
  console.log(
    marked.length
      ? `Marcados: ${marked.map(([k, n]) => `${k} ${n}`).join(', ')}.`
      : 'No había nada para marcar.',
  );
  console.log(
    `Cantidades: iguales antes y después (${Object.values(r.after).reduce((a, b) => a + b, 0)} documentos).`,
  );
  if (r.dropped.length) console.log(`Índices viejos que se sacaron: ${r.dropped.join(', ')}.`);
} catch (err) {
  console.error(`\n${err.message}`);
  process.exitCode = 1;
}
await disconnectDb();
