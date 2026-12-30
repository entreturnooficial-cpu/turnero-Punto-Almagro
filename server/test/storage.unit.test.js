import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { S3Client } from '@aws-sdk/client-s3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStorage } from '../src/adapters/storage.adapter.js';

/** El almacenamiento de producción (Cloudflare R2), con lo que contesta de mentira. */
describe('archivos en R2', () => {
  afterEach(() => vi.restoreAllMocks());
  const storage = createStorage({
    features: { r2: true },
    R2_ACCOUNT_ID: 'cuenta',
    R2_ACCESS_KEY_ID: 'prueba',
    R2_SECRET_ACCESS_KEY: 'prueba',
    R2_BUCKET: 'fotos',
  });
  const answers = (fn) => vi.spyOn(S3Client.prototype, 'send').mockImplementation(fn);

  it('devuelve el archivo de a pedazos', async () => {
    const send = answers(async () => ({ Body: Readable.from(['una ', 'foto']) }));
    expect(await text(await storage.open('fotos/entrada/ab12cd34.jpg'))).toBe('una foto');
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: 'fotos', Key: 'fotos/entrada/ab12cd34.jpg' });
  });

  it('si no está, devuelve null; si R2 falla, avisa', async () => {
    const failing = (name) => async () => {
      throw Object.assign(new Error(name), { name });
    };
    answers(failing('NoSuchKey'));
    expect(await storage.open('x')).toBeNull();
    answers(failing('InternalError'));
    await expect(storage.open('x')).rejects.toThrow('InternalError');
  });
});
