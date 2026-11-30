import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, testEnv } from './helpers.js';
import { loadEnv } from '../src/configs/app.config.js';

describe('base del servidor', () => {
  const { app } = makeApp();

  it('responde el health con la base conectada', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, db: 'conectada' });
  });

  it('devuelve 404 con formato de error para rutas inexistentes', async () => {
    const res = await request(app).get('/api/no-existe');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('rechaza JSON mal formado con 400', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"roto":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('permite CORS con credenciales solo desde el front', async () => {
    const ok = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const other = await request(app).get('/api/health').set('Origin', 'https://otro-sitio.com');
    // cors responde siempre con el origen permitido; el navegador bloquea al que no coincide.
    expect(other.headers['access-control-allow-origin']).not.toBe('https://otro-sitio.com');
  });
});

describe('configuración', () => {
  it('detecta qué integraciones están activas', () => {
    const env = testEnv({ MP_ACCESS_TOKEN: 'TEST-123' });
    expect(env.features).toEqual({ mercadoPago: true, mpOAuth: false, r2: false, resend: false });
  });

  it('para conectar Mercado Pago pide las tres variables y una llave válida', () => {
    expect(() => testEnv({ MP_CLIENT_ID: '123' })).toThrow(/faltan: MP_CLIENT_SECRET, MP_TOKEN_KEY/);
    expect(() => testEnv({ MP_CLIENT_ID: '1', MP_CLIENT_SECRET: 's', MP_TOKEN_KEY: 'corta' })).toThrow(
      /32 bytes/,
    );
    const env = testEnv({ MP_CLIENT_ID: '1', MP_CLIENT_SECRET: 's', MP_TOKEN_KEY: 'a'.repeat(64) });
    expect(env.features.mpOAuth).toBe(true);
  });

  it('corta con un mensaje claro si falta algo obligatorio', () => {
    expect(() => loadEnv({ NODE_ENV: 'test' })).toThrow(/MONGODB_URI/);
    expect(() => loadEnv({ MONGODB_URI: 'x', JWT_SECRET: 'corto' })).toThrow(/32 caracteres/);
  });
});
