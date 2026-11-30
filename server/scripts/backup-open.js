/*
 * Abre una copia de seguridad (archivo .ecopia bajado de R2: backups/AAAA-MM-DD.ecopia).
 *   npm run backup:open -w server -- <archivo.ecopia> <llave-privada.pem>              → la abre y cuenta qué tiene
 *   npm run backup:open -w server -- <archivo.ecopia> <llave-privada.pem> --restore    → la carga en la base de server/.env
 * Restaurar solo funciona en una base vacía (o con --force, que BORRA lo que haya). La base de destino es
 * la de MONGODB_URI + MONGODB_DB: en tu compu, la de prueba, salvo que la cambies a propósito.
 * Después de restaurar: la administradora vuelve a conectar Mercado Pago (los pases no van en la copia).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { askSecret, ask } from './ask.js';
import { openBackup, restoreDatabase } from '../src/services/backup.service.js';
import { loadEnv } from '../src/configs/app.config.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import '../src/DAO/mongo/models/index.js';

const [file, keyFile, ...flags] = process.argv.slice(2);
if (!file || !keyFile) {
  console.error(
    'Uso: npm run backup:open -w server -- <archivo.ecopia> <llave-privada.pem> [--restore] [--force]',
  );
  process.exit(1);
}
const phrase = await askSecret('Frase de la llave: ');
let privateKey;
try {
  privateKey = crypto.createPrivateKey({ key: fs.readFileSync(keyFile), passphrase: phrase });
} catch {
  console.error('No se pudo abrir la llave: revisá la frase.');
  process.exit(1);
}
const text = openBackup(fs.readFileSync(file), privateKey);
const { collections } = mongoose.mongo.BSON.EJSON.parse(text, { relaxed: false });
console.log('La copia se abrió bien. Tiene:');
for (const [name, docs] of Object.entries(collections)) console.log(`  ${name.padEnd(20)} ${docs.length}`);

if (flags.includes('--restore')) {
  const env = loadEnv();
  const db = resolveDatabase(env);
  if (db.error) {
    console.error(db.error);
    process.exit(1);
  }
  const force = flags.includes('--force');
  const ok = await ask(
    `Se va a restaurar en la base "${db.name}"${force ? ' BORRANDO lo que tenga' : ''}. Escribí "restaurar" para seguir: `,
  );
  if (ok !== 'restaurar') process.exit(0);
  await mongoose.connect(env.MONGODB_URI, { dbName: db.name });
  const counts = await restoreDatabase(text, { force });
  console.log('Restaurada:', counts);
  console.log('Falta: que la administradora vuelva a conectar Mercado Pago desde Ajustes.');
  await mongoose.disconnect();
}
