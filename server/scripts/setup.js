/*
 * Puesta en marcha de PRODUCCIÓN (una sola vez, con la base vacía): crea la cuenta de la administradora,
 * los boxes y las categorías iniciales, sin datos de ejemplo. Los ajustes se crean solos con los valores
 * de fábrica y se completan desde la página (Ajustes).
 *   npm run setup -w server
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env apuntando a producción).
 * No borra nada: si ya hay una administradora, no hace nada. Si el mail ya tiene una cuenta (por ejemplo,
 * de inquilino), ofrece convertirla en administración.
 */
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { User, Box, Category } from '../src/DAO/mongo/models/index.js';
import { createSettingsService } from '../src/services/settings.service.js';
import { ask } from './ask.js';
import { createOrPromoteAdmin } from './admin-account.js';

const env = loadEnv();
// En producción el control de nombres deja usar la base real; acá se respeta igual el de desarrollo.
const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}
await connectDb(env.MONGODB_URI, db.name);
console.log(`Base: ${db.name}`);

if (await User.exists({ role: 'admin' })) {
  console.log('Ya hay una administradora: no hago nada. Para sumar otra: npm run admin:add -w server');
  await disconnectDb();
  process.exit(0);
}

const admin = await createOrPromoteAdmin({
  emailQuestion: 'Mail de la administradora (con el que va a entrar): ',
  nameQuestion: 'Nombre y apellido de la administradora: ',
  defaultName: 'Yanina Onzari',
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
const how = admin.promoted ? 'con la contraseña que ya tenía' : 'con la contraseña que elegiste';
console.log(`\nListo: ${admin.name} (${admin.email}) ya puede entrar ${how}.`);
console.log('Completá Ajustes: horarios, precios, categorías, aviso de datos personales, facturación');
console.log('y conectá Mercado Pago (con la cuenta de la dueña).');
await disconnectDb();
