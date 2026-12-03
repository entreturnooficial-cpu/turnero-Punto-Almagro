/*
 * Suma otra cuenta de administración (por ejemplo, la de soporte de Entreturno o la de la dueña
 * cuando ya hay una). No toca boxes, ajustes ni datos: para la puesta en marcha está `npm run setup`.
 *   npm run admin:add -w server
 * Si el mail ya tiene una cuenta (por ejemplo, de inquilino), ofrece convertirla en administración.
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { connectDb, disconnectDb } from '../src/db/index.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { createOrPromoteAdmin } from './admin-account.js';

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

const admin = await createOrPromoteAdmin({
  emailQuestion: 'Mail con el que va a entrar: ',
  nameQuestion: 'Nombre de la cuenta (por ejemplo, Soporte Entreturno): ',
});
if (admin) console.log(`\nListo: ${admin.name} (${admin.email}) ya puede entrar como administración.`);
else console.log('No se creó nada.');
await disconnectDb();
process.exit(admin ? 0 : 1);
