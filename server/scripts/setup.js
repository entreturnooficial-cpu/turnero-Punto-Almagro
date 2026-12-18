/*
 * Alta de un consultorio (una vez por consultorio): le da su dirección (<dirección>.<SITE_DOMAIN>), crea
 * la cuenta de la administradora, los boxes y la categoría inicial, sin datos de ejemplo. Los ajustes se
 * crean solos con los valores de fábrica y se completan desde la página (Ajustes).
 *   npm run setup -w server
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env apuntando a producción).
 * No borra nada: si ese consultorio ya tiene una administradora, no hace nada. Si el mail ya tiene una cuenta
 * en ese consultorio (por ejemplo, de profesional), ofrece convertirla en administración.
 */
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { User, Box, Category } from '../src/DAO/mongo/models/index.js';
import { createSettingsService } from '../src/services/settings.service.js';
import { createSitesService } from '../src/services/sites.service.js';
import { setDefaultSite } from '../src/utils/site-context.util.js';
import { ask } from './ask.js';
import { adminDoneMessage, createOrPromoteAdmin } from './admin-account.js';

const env = loadEnv();
// En producción el control de nombres deja usar la base real; acá se respeta igual el de desarrollo.
const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}
await connectDb(env.MONGODB_URI, db.name);
console.log(`Base: ${db.name}`);

// Primero, de qué consultorio se trata: su dirección. Si no existe todavía, se da de alta.
const sites = createSitesService({ env, logger: console });
const slug = (
  await ask('Dirección del consultorio (lo que va antes del primer punto, por ejemplo puntoalmagro): ')
).toLowerCase();
let site = await sites.findBySlug(slug);
if (!site) {
  const siteName = await ask('Nombre del consultorio (como se va a ver en la página): ');
  const tagline = await ask('Lema, la frase que va debajo del nombre (opcional): ');
  const accreditation = await ask('Habilitaciones del lugar, si las tiene (opcional): ');
  try {
    site = await sites.create({ slug, name: siteName, tagline, accreditation });
  } catch (err) {
    console.error(err.message);
    await disconnectDb();
    process.exit(1);
  }
}
setDefaultSite(site);
console.log(`Consultorio: ${site.name} · ${sites.urlOf(site)}`);

if (await User.exists({ role: 'admin' })) {
  console.log(
    'Ese consultorio ya tiene una administradora: no hago nada. Para sumar otra: npm run admin:add -w server',
  );
  await disconnectDb();
  process.exit(0);
}

const admin = await createOrPromoteAdmin({
  emailQuestion: 'Mail de la administradora (con el que va a entrar): ',
  nameQuestion: 'Nombre y apellido de la administradora: ',
});
if (!admin) {
  console.log('No se creó nada.');
  await disconnectDb();
  process.exit(1);
}

if (!(await Box.exists({}))) {
  const boxes = Number((await ask('¿Cuántos boxes? [3]: ')) || 3);
  await Box.insertMany(
    Array.from({ length: boxes }, (_, i) => ({ name: `Box ${i + 1}`, desc: '', order: i + 1 })),
  );
}
const settings = await createSettingsService().get();
if (!(await Category.exists({}))) {
  await Category.create({ name: 'General', pricePerHour: settings.pricePerHour, order: 1 });
}
console.log(`\n${adminDoneMessage(admin)} Entra en ${sites.urlOf(site)}.`);
console.log('Completá Ajustes: horarios, precios, categorías, aviso de datos personales, facturación');
console.log('y conectá Mercado Pago (con la cuenta de la dueña).');
await disconnectDb();
