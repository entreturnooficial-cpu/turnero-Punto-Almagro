import { describe, it, expect } from 'vitest';
import { loadEnv, productionWarnings } from '../src/configs/app.config.js';

/*
 * La configuración del servidor publicado. Lo que dejaría el sistema roto o inseguro no lo deja arrancar;
 * lo que solo falta prender (mails, archivos, copias) lo avisa al arrancar, para que se vea en el registro.
 */
const BASE = {
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb+srv://usuario:clave@cluster.ejemplo.mongodb.net/',
  MONGODB_DB: 'entreturno-boxes',
  JWT_SECRET: 'j'.repeat(48),
  SITE_DOMAIN: 'entreturno.com.ar',
  PROXY_SECRET: 'p'.repeat(48),
};
const MP = {
  MP_CLIENT_ID: '1234567890',
  MP_CLIENT_SECRET: 'secreto-de-la-aplicacion',
  MP_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
  PUBLIC_API_URL: 'https://entreturno-boxes.up.railway.app/',
};
const TODO = {
  ...BASE,
  ...MP,
  MP_WEBHOOK_SECRET: 'clave-de-los-avisos',
  RESEND_API_KEY: 're_prueba',
  R2_ACCOUNT_ID: 'cuenta',
  R2_ACCESS_KEY_ID: 'llave',
  R2_SECRET_ACCESS_KEY: 'secreto',
  R2_BUCKET: 'entreturno-boxes',
  BACKUP_PUBLIC_KEYS: 'llave-publica',
  SUPPORT_EMAIL: 'soporte@ejemplo.com',
};
const without = (obj, ...keys) => Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));

describe('configuración de producción', () => {
  it('con varios consultorios no arranca sin el secreto del proxy', () => {
    expect(() => loadEnv(without(BASE, 'PROXY_SECRET'))).toThrow(/PROXY_SECRET/);
    expect(loadEnv(BASE)).toMatchObject({ isProd: true, SITE_DOMAIN: 'entreturno.com.ar' });
  });

  it('un solo consultorio, sin una dirección para cada uno, no necesita el proxy', () => {
    const env = loadEnv({ ...without(BASE, 'PROXY_SECRET', 'SITE_DOMAIN'), DEFAULT_SITE: 'puntoalmagro' });
    expect(env).toMatchObject({ isProd: true, DEFAULT_SITE: 'puntoalmagro' });
  });

  it('con Mercado Pago pide la dirección pública del servidor, con https y sin barra final', () => {
    expect(() => loadEnv({ ...BASE, ...without(MP, 'PUBLIC_API_URL') })).toThrow(/PUBLIC_API_URL/);
    expect(() => loadEnv({ ...BASE, MP_ACCESS_TOKEN: 'APP_USR-1' })).toThrow(/PUBLIC_API_URL/);
    expect(() =>
      loadEnv({ ...BASE, ...MP, PUBLIC_API_URL: 'http://entreturno-boxes.up.railway.app' }),
    ).toThrow(/https/);
    expect(loadEnv({ ...BASE, ...MP }).PUBLIC_API_URL).toBe('https://entreturno-boxes.up.railway.app');
  });

  it('en la compu no pide nada de eso', () => {
    const env = loadEnv({
      ...without(BASE, 'PROXY_SECRET'),
      ...without(MP, 'PUBLIC_API_URL'),
      NODE_ENV: 'development',
    });
    expect(env).toMatchObject({ isProd: false, features: { mpOAuth: true } });
  });

  it('avisa lo que falta para trabajar de verdad, y nada si está todo', () => {
    const faltan = productionWarnings(loadEnv(BASE));
    expect(faltan).toEqual([
      expect.stringMatching(/^Mercado Pago: faltan MP_CLIENT_ID/),
      expect.stringMatching(/^Mails: falta RESEND_API_KEY/),
      expect.stringMatching(/^Archivos: faltan R2_ACCOUNT_ID/),
      expect.stringMatching(/^Copia diaria: falta BACKUP_PUBLIC_KEYS/),
    ]);
    expect(productionWarnings(loadEnv(TODO))).toEqual([]);

    // Mercado Pago sin la clave de los avisos, y la copia sin a quién avisar si falla.
    expect(productionWarnings(loadEnv(without(TODO, 'MP_WEBHOOK_SECRET', 'SUPPORT_EMAIL')))).toEqual([
      expect.stringMatching(/MP_WEBHOOK_SECRET/),
      expect.stringMatching(/SUPPORT_EMAIL/),
    ]);
    // Una cuenta fija de Mercado Pago con varios consultorios: la plata de todos iría a esa.
    expect(productionWarnings(loadEnv({ ...TODO, MP_ACCESS_TOKEN: 'APP_USR-1' }))).toEqual([
      expect.stringMatching(/MP_ACCESS_TOKEN/),
    ]);
  });
});
