/*
 * Genera una llave para las copias de seguridad (en la compu de quien las va a poder abrir).
 *   npm run backup:keygen -w server -- <carpeta>
 * Pide una frase (mínimo 12 caracteres) y deja en la carpeta:
 *   - copia-llave-privada.pem  → NO se comparte ni se sube a ningún lado (está protegida con la frase)
 *   - copia-llave-publica.txt  → va en BACKUP_PUBLIC_KEYS del servidor (si hay varias, separadas por coma)
 * Si se pierden todas las llaves privadas o sus frases, las copias no se pueden abrir más.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { askSecret } from './ask.js';
import { keyId } from '../src/services/backup.service.js';

const dir = path.resolve(process.argv[2] ?? '.');
const privFile = path.join(dir, 'copia-llave-privada.pem');
const pubFile = path.join(dir, 'copia-llave-publica.txt');
if (fs.existsSync(privFile)) {
  console.error(`Ya hay una llave en ${privFile}. No la piso: elegí otra carpeta.`);
  process.exit(1);
}
const phrase = await askSecret('Frase para proteger la llave (mínimo 12 caracteres): ');
if (phrase.length < 12) {
  console.error('La frase es muy corta.');
  process.exit(1);
}
if ((await askSecret('Repetila: ')) !== phrase) {
  console.error('No coinciden.');
  process.exit(1);
}
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 3072,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: phrase },
});
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(privFile, privateKey, { mode: 0o600 });
const oneLine = Buffer.from(publicKey).toString('base64');
fs.writeFileSync(pubFile, oneLine + '\n');
console.log(`\nListo (llave ${keyId(crypto.createPublicKey(publicKey))}).`);
console.log(`Privada: ${privFile}  ← guardala en un lugar seguro, con la frase.`);
console.log(`Pública: ${pubFile}  ← su contenido va en BACKUP_PUBLIC_KEYS del servidor.`);
