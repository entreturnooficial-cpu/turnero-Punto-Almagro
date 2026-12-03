/*
 * Suma otra cuenta de administración (por ejemplo, la de soporte de Entreturno o la de la dueña
 * cuando ya hay una). No toca boxes, ajustes ni datos: para la puesta en marcha está `npm run setup`.
 *   npm run admin:add -w server
 * Si el mail ya tiene cuenta de profesional, ofrece convertirla en administración (mantiene su contraseña).
 * Las cuentas de SOPORTE no reciben los avisos de la administración mientras haya otra administradora
 * (la dueña). Si el mail ya es de una cuenta de administración, permite marcarla o desmarcarla como soporte.
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { adminDoneMessage, createOrPromoteAdmin } from './admin-account.js';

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

const admin = await createOrPromoteAdmin({
  emailQuestion: 'Mail con el que va a entrar: ',
  nameQuestion: 'Nombre de la cuenta (por ejemplo, Soporte Entreturno): ',
});
console.log(admin ? `\n${adminDoneMessage(admin)}` : 'No se hizo ningún cambio.');
await disconnectDb();
process.exit(admin ? 0 : 1);
