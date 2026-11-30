/*
 * Puesta en marcha de PRODUCCIÓN (una sola vez, con la base vacía): crea la cuenta de la administradora,
 * los boxes y las categorías iniciales, sin datos de ejemplo. Los ajustes se crean solos con los valores
 * de fábrica y se completan desde la página (Ajustes).
 *   npm run setup -w server
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env apuntando a producción).
 * No borra nada: si ya hay una administradora, no hace nada.
 */
import mongoose from 'mongoose';
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { hashPassword } from '../src/services/auth.service.js';
import { User, Box, Category } from '../src/DAO/mongo/models/index.js';
import { createSettingsService } from '../src/services/settings.service.js';
import { ask, askSecret } from './ask.js';

const env = loadEnv();
// En producción el control de nombres deja usar la base real; acá se respeta igual el de desarrollo.
const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}
await mongoose.connect(env.MONGODB_URI, { dbName: db.name, serverSelectionTimeoutMS: 10000 });
console.log(`Base: ${db.name}`);

if (await User.exists({ role: 'admin' })) {
  console.log('Ya hay una administradora: no hago nada.');
  await mongoose.disconnect();
  process.exit(0);
}

const name = (await ask('Nombre y apellido de la administradora: ')) || 'Yanina Onzari';
const email = (await ask('Su mail (con el que va a entrar): ')).toLowerCase();
if (!/^\S+@\S+\.\S+$/.test(email)) {
  console.error('El mail no parece válido.');
  process.exit(1);
}
const password = await askSecret('Contraseña (mínimo 8 caracteres): ');
if (password.length < 8 || password !== (await askSecret('Repetila: '))) {
  console.error('La contraseña es corta o no coincide.');
  process.exit(1);
}
const boxes = Number((await ask('¿Cuántos boxes? [3]: ')) || 3);

await User.create({
  role: 'admin',
  status: 'aprobado',
  name,
  email,
  emailVerified: true,
  passwordHash: await hashPassword(password),
});
if (!(await Box.exists({}))) {
  await Box.insertMany(
    Array.from({ length: boxes }, (_, i) => ({ name: `Box ${i + 1}`, desc: '', order: i + 1 })),
  );
}
const settings = await createSettingsService().get();
if (!(await Category.exists({}))) {
  await Category.create({ name: 'General', pricePerHour: settings.pricePerHour, order: 1 });
}
console.log(
  `\nListo: ${name} (${email}) ya puede entrar. Completá Ajustes: horarios, precios, datos para transferir,`,
);
console.log('categorías, aviso de datos personales, facturación y conectá Mercado Pago.');
await mongoose.disconnect();
