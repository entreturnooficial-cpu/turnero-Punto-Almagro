/*
 * Carga los datos de ejemplo en la base de MONGODB_URI, en un consultorio: el de DEFAULT_SITE (o "demo").
 * Si ese consultorio no existe, lo crea. Los demás consultorios no se tocan.
 *   npm run seed -w server
 * ¡Borra los datos que siembra! No corre en producción salvo con --force.
 * Contraseña de todos los usuarios: SEED_PASSWORD o "demo1234".
 */
import { loadEnv } from '../configs/app.config.js';
import { connectDb, disconnectDb } from '../db/index.js';
import { seedDatabase } from './seed-database.js';
import { isTestDbName, resolveDatabase } from '../utils/database-name.util.js';
import { createSitesService } from '../services/sites.service.js';
import { setDefaultSite } from '../utils/site-context.util.js';

const env = loadEnv();
if (env.isProd && !process.argv.includes('--force')) {
  console.error('NODE_ENV=production: el seed borra datos. Si de verdad querés correrlo, agregá --force.');
  process.exit(1);
}

const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}
// Aunque se fuerce en producción, nunca borra una base que no sea de prueba sin --force.
if (!isTestDbName(db.name) && !process.argv.includes('--force')) {
  console.error(
    `El seed borra datos y "${db.name}" no es una base de prueba. Si de verdad querés, agregá --force.`,
  );
  process.exit(1);
}

const password = process.env.SEED_PASSWORD || 'demo1234';
await connectDb(env.MONGODB_URI, db.name);
console.log(`Base: ${db.name}`);
const sites = createSitesService({ env, logger: console });
const slug = env.DEFAULT_SITE ?? 'demo';
const site =
  (await sites.findBySlug(slug)) ??
  (await sites.create({ slug, name: 'Consultorio de ejemplo', tagline: 'Alquiler de boxes por turnos' }));
setDefaultSite(site);
console.log(`Consultorio: ${site.name} (${sites.urlOf(site)})`);
const { users } = await seedDatabase({ password });
console.log(
  `Listo: ${Object.keys(users).length} usuarios, 3 boxes, reservas y bloqueos de ejemplo. Contraseña de todos: ${password}`,
);
for (const u of Object.values(users))
  console.log(
    `  ${u.email.padEnd(20)} ${u.role === 'admin' ? 'administradora' : `profesional (${u.status})`}`,
  );
await disconnectDb();
