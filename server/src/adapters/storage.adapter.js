import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Dónde se guardan los archivos (fotos y copias de seguridad). Con credenciales de Cloudflare R2 usa el bucket (privado, se lee
 * con una URL firmada que vence en 5 minutos); si no, una carpeta local (desarrollo).
 *   put(key, buffer, mime)  → guarda
 *   locate(key)             → { url } (R2) o { file } (ruta local) para mostrarlo
 *   list(prefix)            → [{ key, lastModified }] (para las copias de seguridad)
 *   remove(key)             → borra
 */
export function createStorage(env, { localDir = path.join(SERVER_ROOT, 'uploads') } = {}) {
  if (env.features.r2) {
    const s3 = new S3Client({
      region: 'auto',
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
    });
    return {
      provider: 'r2',
      async put(key, buffer, mime) {
        await s3.send(
          new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, Body: buffer, ContentType: mime }),
        );
      },
      async locate(key) {
        const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }), {
          expiresIn: 300,
        });
        return { url };
      },
      async list(prefix) {
        const out = [];
        let token;
        do {
          const r = await s3.send(
            new ListObjectsV2Command({ Bucket: env.R2_BUCKET, Prefix: prefix, ContinuationToken: token }),
          );
          for (const o of r.Contents ?? []) out.push({ key: o.Key, lastModified: o.LastModified });
          token = r.IsTruncated ? r.NextContinuationToken : undefined;
        } while (token);
        return out;
      },
      async remove(key) {
        await s3.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: key }));
      },
    };
  }

  const resolve = (key) => {
    const file = path.resolve(localDir, key);
    if (!file.startsWith(path.resolve(localDir) + path.sep)) throw new Error('Ruta de archivo inválida');
    return file;
  };
  return {
    provider: 'local',
    async put(key, buffer) {
      const file = resolve(key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, buffer);
    },
    async locate(key) {
      const file = resolve(key);
      await fs.access(file);
      return { file };
    },
    async list(prefix) {
      // prefix es una carpeta ("backups/"): se listan los archivos de adentro.
      const dir = resolve(prefix.endsWith('/') ? prefix + '_' : prefix + '/_');
      const base = path.dirname(dir);
      const names = await fs.readdir(base).catch(() => []);
      const out = [];
      for (const name of names) {
        const stat = await fs.stat(path.join(base, name));
        if (stat.isFile())
          out.push({
            key: path.relative(localDir, path.join(base, name)).split(path.sep).join('/'),
            lastModified: stat.mtime,
          });
      }
      return out;
    },
    async remove(key) {
      await fs.rm(resolve(key), { force: true });
    },
  };
}

/** Tipos aceptados, reconocidos por su contenido (no por el nombre ni lo que diga el navegador). */
const SIGNATURES = [
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    test: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  },
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.toString('latin1', 0, 5) === '%PDF-' },
];

/** Lo mismo, pero solo si es una foto que se puede mostrar. */
export function detectImage(buffer) {
  const type = detectFileType(buffer);
  return type?.mime.startsWith('image/') ? type : null;
}

export function detectFileType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  return SIGNATURES.find((s) => s.test(buffer)) ?? null;
}
