import crypto from 'node:crypto';
import zlib from 'node:zlib';
import mongoose from 'mongoose';
import { localNow, addDays } from '../utils/time.util.js';
import * as T from '../utils/mail-templates.util.js';
import { hideLinkTokens } from '../utils/link-tokens.util.js';

const { EJSON } = mongoose.mongo.BSON;
export const BACKUP_FORMAT = 'onzari-copia-1';
const PREFIX = 'backups/';
const KEEP_DAYS = 30;

/*
 * Qué va en la copia: los datos de todos los consultorios. NO van los pases de Mercado Pago (la cuenta
 * se vuelve a conectar después de restaurar), los códigos de los mails (de un solo uso), el ticket
 * de ARCA, los candados ni las retenciones de días.
 */
const SKIP = new Set(['MpAccount', 'MpOAuthState', 'ArcaTicket', 'Lock', 'BoxDay']);
const SECRET_USER_FIELDS = ['resetTokenHash', 'resetTokenExpires', 'emailTokenHash', 'emailTokenExpires'];

/** Las llaves públicas de BACKUP_PUBLIC_KEYS (PEM, o base64 de PEM, separadas por coma). */
export function parsePublicKeys(value) {
  if (!value) return [];
  return value
    .split(',') // ni el PEM ni el base64 tienen comas
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => (v.includes('-----BEGIN') ? v : Buffer.from(v, 'base64').toString('utf8')))
    .map((pem) => crypto.createPublicKey(pem.replace(/\\n/g, '\n')));
}

export const keyId = (publicKey) =>
  crypto
    .createHash('sha256')
    .update(publicKey.export({ type: 'spki', format: 'der' }))
    .digest('hex')
    .slice(0, 16);

/**
 * Cifra con una llave AES nueva, y esa llave con cada llave pública (RSA-OAEP): para abrir la copia
 * hace falta una de las llaves privadas (y su frase). Ni el almacenamiento ni el servidor pueden leerla.
 */
export function sealBackup(payload, publicKeys) {
  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const data = Buffer.concat([cipher.update(zlib.gzipSync(payload)), cipher.final()]);
  return Buffer.from(
    JSON.stringify({
      format: BACKUP_FORMAT,
      createdAt: new Date().toISOString(),
      keys: publicKeys.map((k) => ({
        id: keyId(k),
        key: crypto
          .publicEncrypt(
            { key: k, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
            aesKey,
          )
          .toString('base64'),
      })),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    }),
  );
}

/** Abre una copia con una llave privada (objeto KeyObject). Devuelve el texto EJSON. */
export function openBackup(buffer, privateKey) {
  const box = JSON.parse(buffer.toString('utf8'));
  if (box.format !== BACKUP_FORMAT) throw new Error('No es una copia de seguridad de este sistema.');
  const mine = keyId(crypto.createPublicKey(privateKey));
  const entry = box.keys.find((k) => k.id === mine);
  if (!entry) throw new Error('Esta copia no se cifró para esa llave.');
  const aesKey = crypto.privateDecrypt(
    { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(entry.key, 'base64'),
  );
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  const gz = Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]);
  return zlib.gunzipSync(gz).toString('utf8');
}

/** Todos los datos, en EJSON (conserva ObjectId y fechas para restaurar tal cual). */
export async function dumpDatabase() {
  const collections = {};
  for (const [name, model] of Object.entries(mongoose.models)) {
    if (SKIP.has(name)) continue;
    let docs = await model.collection.find({}).toArray();
    if (name === 'User')
      docs = docs.map((u) =>
        Object.fromEntries(Object.entries(u).filter(([k]) => !SECRET_USER_FIELDS.includes(k))),
      );
    collections[model.collection.collectionName] = docs;
  }
  return EJSON.stringify({ format: BACKUP_FORMAT, collections }, { relaxed: false });
}

/** Un dato de la base en JSON común: identificadores como texto y fechas en formato ISO. */
function plain(v) {
  if (v === null || v === undefined) return v;
  if (v instanceof Date) return v.toISOString();
  if (v._bsontype === 'ObjectId') return v.toHexString();
  if (v._bsontype === 'Binary' || Buffer.isBuffer(v)) return Buffer.from(v.buffer ?? v).toString('base64');
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

export const EXPORT_FORMAT = 'entreturno-datos-1';
const EXPORT_HIDDEN_USER_FIELDS = new Set(['passwordHash', 'tokenVersion', ...SECRET_USER_FIELDS]);

/** Qué hay en cada parte del archivo, para quien lo abra. */
const WHAT_IS = {
  users: 'Las cuentas: administración y profesionales (sin contraseñas).',
  settings: 'Los ajustes del consultorio (horarios, precios, reglas, facturación).',
  boxes: 'Los boxes.',
  categories: 'Las categorías de profesionales y su precio por hora.',
  machines: 'Las máquinas que se alquilan con el box.',
  reservations: 'Las reservas, con sus pagos.',
  checkouts: 'Los cobros iniciados con Mercado Pago.',
  refunds: 'Las devoluciones.',
  invoices: 'Las facturas de ARCA.',
  blocks: 'Los bloqueos de la agenda.',
  windows: 'Los ratos libres agregados a mano.',
  waitlistentries: 'La lista de espera.',
  termsversions: 'Cada versión del reglamento.',
  consents: 'Qué versión del aviso de datos personales aceptó cada profesional.',
  notifications: 'Los avisos que se mostraron en la página.',
  emaillogs: 'Los mails que se mandaron.',
};

/**
 * Todos los datos de UN consultorio, para entregárselos (el contrato lo pide): legibles (JSON, fechas ISO),
 * sin contraseñas, sin los códigos de los mails ni los pases de Mercado Pago, y sin lo que es interno del
 * sistema (las retenciones de días). Las fotos no van: quedan en el almacenamiento.
 */
export async function exportSiteData(site, now = new Date()) {
  const collections = {};
  for (const [name, model] of Object.entries(mongoose.models)) {
    if (SKIP.has(name) || !model.schema.path('site')) continue;
    let docs = await model.collection.find({ site: site._id }).toArray();
    if (name === 'User') {
      docs = docs.map((u) =>
        Object.fromEntries(Object.entries(u).filter(([k]) => !EXPORT_HIDDEN_USER_FIELDS.has(k))),
      );
    }
    if (name === 'EmailLog') docs = docs.map((m) => ({ ...m, body: hideLinkTokens(m.body) }));
    collections[model.collection.collectionName] = docs.map(plain);
  }
  const what = Object.fromEntries(Object.keys(collections).map((c) => [c, WHAT_IS[c] ?? '']));
  return {
    format: EXPORT_FORMAT,
    exportedAt: now.toISOString(),
    site: plain({
      _id: site._id,
      slug: site.slug,
      name: site.name,
      subtitle: site.subtitle ?? '',
      tagline: site.tagline ?? '',
      accreditation: site.accreditation ?? '',
    }),
    what,
    collections,
  };
}

/**
 * Restaura una copia abierta en la base conectada. Es todo o nada por colección y no hace nada si
 * la base ya tiene datos (salvo force). La usa scripts/backup-open.js.
 */
export async function restoreDatabase(ejsonText, { force = false } = {}) {
  const { collections } = EJSON.parse(ejsonText, { relaxed: false });
  const db = mongoose.connection.db;
  if (!force) {
    for (const name of Object.keys(collections)) {
      if ((await db.collection(name).countDocuments()) > 0) {
        throw new Error(`La base ya tiene datos (${name}). Restaurá en una base vacía o usá --force.`);
      }
    }
  }
  const counts = {};
  for (const [name, docs] of Object.entries(collections)) {
    if (force) await db.collection(name).deleteMany({});
    if (docs.length) await db.collection(name).insertMany(docs);
    counts[name] = docs.length;
  }
  return counts;
}

/** La copia de cada noche: se guarda cifrada en el almacenamiento (R2) y se borran las de más de 30 días. */
export function createBackupService({ env, logger, mailer, clock, storage }) {
  const keys = parsePublicKeys(env.BACKUP_PUBLIC_KEYS);

  async function alert(detail) {
    if (!env.SUPPORT_EMAIL || !mailer) return;
    const [subject, text, look] = T.copiaFallo(detail);
    await mailer.send({ to: env.SUPPORT_EMAIL, subject, text, look }).catch(() => {});
  }

  async function run() {
    if (!keys.length) {
      if (env.isProd) await alert('falta BACKUP_PUBLIC_KEYS (la llave pública para cifrarla).');
      logger.warn('Copia de seguridad: no hay llave pública configurada (BACKUP_PUBLIC_KEYS).');
      return null;
    }
    try {
      const today = localNow(clock()).date;
      const sealed = sealBackup(await dumpDatabase(), keys);
      const key = `${PREFIX}${today}.ecopia`;
      await storage.put(key, sealed, 'application/octet-stream');
      const limit = addDays(today, -KEEP_DAYS);
      for (const item of await storage.list(PREFIX)) {
        const day = item.key.slice(PREFIX.length, PREFIX.length + 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < limit) await storage.remove(item.key);
      }
      logger.info({ key, bytes: sealed.length }, 'Copia de seguridad guardada');
      return { key, bytes: sealed.length };
    } catch (err) {
      logger.error({ err }, 'No se pudo hacer la copia de seguridad');
      await alert(err.message);
      return null;
    }
  }

  return { run };
}
