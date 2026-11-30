import crypto from 'node:crypto';

/*
 * Cifrado de datos sensibles guardados en la base (los pases de Mercado Pago de la dueña).
 * AES-256-GCM: si alguien cambia un byte, descifrar falla en vez de devolver basura.
 * La llave (32 bytes) viene de MP_TOKEN_KEY, en base64 o hexadecimal, y nunca se guarda en la base.
 */

/** Convierte la llave de la variable de entorno en 32 bytes, o null si no sirve. */
export function parseKey(text) {
  if (!text) return null;
  const t = text.trim();
  const buf = /^[0-9a-f]{64}$/i.test(t) ? Buffer.from(t, 'hex') : Buffer.from(t, 'base64');
  return buf.length === 32 ? buf : null;
}

/** "v1.<iv>.<tag>.<datos>" en base64url. */
export function encrypt(plain, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

export function decrypt(box, key) {
  const [v, iv, tag, data] = String(box).split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Dato cifrado con formato desconocido');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

/** Para PKCE y el "state" de OAuth: texto al azar apto para direcciones. */
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256Base64Url = (text) => crypto.createHash('sha256').update(text).digest('base64url');
