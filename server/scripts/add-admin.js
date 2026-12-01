/*
 * Suma otra cuenta de administración (por ejemplo, la de soporte de Entreturno o la de la dueña
 * cuando ya hay una). No toca boxes, ajustes ni datos: para la puesta en marcha está `npm run setup`.
 *   npm run admin:add -w server
 * Si el mail ya tiene cuenta de inquilino, no la convierte: avisa y no hace nada.
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { hashPassword } from '../src/services/auth.service.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { ask, askSecret } from './ask.js';

const env = loadEnv();
const db = resolveDatabase(env);
if (db.error) {
  console.error(db.error);
  process.exit(1);
}
await connectDb(env.MONGODB_URI, db.name);
console.log(`Base: ${db.name}`);

const admins = await User.find({ role: 'admin' }).select('email').lean();
console.log(`Administración actual: ${admins.map((a) => a.email).join(', ') || 'ninguna'}`);

const name = await ask('Nombre de la cuenta (por ejemplo, Soporte Entreturno): ');
const email = (await ask('Mail con el que va a entrar: ')).toLowerCase();
if (!name || !/^\S+@\S+\.\S+$/.test(email)) {
  console.error('Falta el nombre o el mail no parece válido.');
  process.exit(1);
}
if (await User.exists({ email })) {
  console.error('Ese mail ya tiene una cuenta. Usá otro mail.');
  await disconnectDb();
  process.exit(1);
}
const password = await askSecret('Contraseña (mínimo 8 caracteres): ');
if (password.length < 8 || password !== (await askSecret('Repetila: '))) {
  console.error('La contraseña es corta o no coincide.');
  await disconnectDb();
  process.exit(1);
}
await User.create({
  role: 'admin',
  status: 'aprobado',
  name,
  email,
  emailVerified: true,
  passwordHash: await hashPassword(password),
});
console.log(`\nListo: ${name} (${email}) ya puede entrar como administración.`);
await disconnectDb();
