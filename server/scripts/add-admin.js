/*
 * Suma otra cuenta de administración a un consultorio (por ejemplo, la de soporte de Entreturno o la de la
 * dueña cuando ya hay una). No toca boxes, ajustes ni datos: para dar de alta un consultorio está `npm run setup`.
 *   npm run admin:add -w server
 * Cada cuenta es de UN consultorio: la de soporte se suma en cada uno donde haga falta.
 * Si el mail ya tiene cuenta de profesional en ese consultorio, ofrece convertirla en administración (mantiene
 * su contraseña). Las cuentas de SOPORTE no reciben los avisos de la administración mientras haya otra
 * administradora (la dueña). Si el mail ya es de una cuenta de administración, permite marcarla o desmarcarla
 * como soporte.
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { createSitesService } from '../src/services/sites.service.js';
import { setDefaultSite } from '../src/utils/site-context.util.js';
import { ask } from './ask.js';
import { adminDoneMessage, createOrPromoteAdmin } from './admin-account.js';

const env = loadEnv();
const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}
await connectDb(env.MONGODB_URI, db.name);
console.log(`Base: ${db.name}`);

const sites = createSitesService({ env, logger: console });
const all = await sites.list();
if (!all.length) {
  console.error('Todavía no hay ningún consultorio: primero, npm run setup -w server.');
  await disconnectDb();
  process.exit(1);
}
console.log(`Consultorios: ${all.map((s) => s.slug).join(', ')}`);
const only = all.length === 1 ? all[0].slug : '';
const slug = ((await ask(`¿En cuál? (su dirección)${only ? ` [${only}]` : ''}: `)) || only).toLowerCase();
const site = await sites.findBySlug(slug);
if (!site) {
  console.error(`No hay ningún consultorio con la dirección "${slug}".`);
  await disconnectDb();
  process.exit(1);
}
setDefaultSite(site);
console.log(`Consultorio: ${site.name} · ${sites.urlOf(site)}`);

const admins = await User.find({ role: 'admin' }).select('email support').lean();
console.log(
  `Administración actual: ${admins.map((a) => `${a.email}${a.support ? ' (soporte)' : ''}`).join(', ') || 'ninguna'}`,
);

const admin = await createOrPromoteAdmin({
  emailQuestion: 'Mail con el que va a entrar: ',
  nameQuestion: 'Nombre de la cuenta (por ejemplo, Soporte Entreturno): ',
});
console.log(admin ? `\n${adminDoneMessage(admin)}` : 'No se hizo ningún cambio.');
await disconnectDb();
process.exit(admin ? 0 : 1);
