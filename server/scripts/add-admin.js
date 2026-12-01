/*
 * Suma otra cuenta de administración (por ejemplo, la de soporte de Entreturno o la de la dueña
 * cuando ya hay una). No toca boxes, ajustes ni datos: para la puesta en marcha está `npm run setup`.
 *   npm run admin:add -w server
 * Si el mail ya tiene cuenta de profesional, no la convierte: avisa y no hace nada.
 * Las cuentas de SOPORTE no reciben los avisos de la administración mientras haya otra administradora
 * (la dueña). Si el mail ya es de una cuenta de administración, permite marcarla o desmarcarla como soporte.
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

const admins = await User.find({ role: 'admin' }).select('email support').lean();
console.log(
  `Administración actual: ${admins.map((a) => `${a.email}${a.support ? ' (soporte)' : ''}`).join(', ') || 'ninguna'}`,
);
const siNo = (answer) => /^s/i.test(String(answer ?? '').trim());

const email = (await ask('Mail con el que va a entrar: ')).toLowerCase();
if (!/^\S+@\S+\.\S+$/.test(email)) {
  console.error('El mail no parece válido.');
  await disconnectDb();
  process.exit(1);
}
const existing = await User.findOne({ email });
if (existing?.role === 'admin') {
  // Ya es de administración: solo se puede marcar o desmarcar como soporte.
  const support = siNo(
    await ask(`Esa cuenta ya es de administración. ¿Es de soporte (no recibe los avisos si está la dueña)? (s/n): `),
  );
  existing.support = support;
  await existing.save();
  console.log(`\nListo: ${existing.name} (${email}) ${support ? 'quedó como soporte' : 'recibe los avisos'}.`);
  await disconnectDb();
  process.exit(0);
}
if (existing) {
  console.error('Ese mail ya tiene una cuenta de profesional. Usá otro mail.');
  await disconnectDb();
  process.exit(1);
}
const name = await ask('Nombre de la cuenta (por ejemplo, Soporte Entreturno): ');
if (!name) {
  console.error('Falta el nombre.');
  await disconnectDb();
  process.exit(1);
}
const support = siNo(
  await ask('¿Es una cuenta de soporte de Entreturno (no recibe los avisos si está la dueña)? (s/n): '),
);
const password = await askSecret('Contraseña (mínimo 8 caracteres): ');
if (password.length < 8 || password !== (await askSecret('Repetila: '))) {
  console.error('La contraseña es corta o no coincide.');
  await disconnectDb();
  process.exit(1);
}
await User.create({
  role: 'admin',
  support,
  status: 'aprobado',
  name,
  email,
  emailVerified: true,
  passwordHash: await hashPassword(password),
});
console.log(`\nListo: ${name} (${email}) ya puede entrar como ${support ? 'soporte' : 'administración'}.`);
await disconnectDb();
