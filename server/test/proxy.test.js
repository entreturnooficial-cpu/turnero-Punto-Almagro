import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import mongoose from 'mongoose';
import { makeApp, seed, SEED_PASSWORD } from './helpers.js';
import { Site } from '../src/DAO/mongo/models/index.js';
import { onRequest } from '../../functions/api/[[path]].js';

/*
 * El camino de producción completo: el navegador le habla a la dirección del consultorio, el proxy de la
 * página (functions/api) le pasa el pedido al servidor diciendo por qué dirección se entró, y el servidor
 * solo le cree al proxy.
 */
const SECRET = 'secreto-del-proxy-de-prueba-con-mas-de-32-letras';

describe('la página y el servidor por la dirección del consultorio', () => {
  let server;
  let env;
  const viaProxy = (url, init = {}) =>
    onRequest({ request: new Request(url, init), env: { API_ORIGIN: env.API_ORIGIN, PROXY_SECRET: SECRET } });

  beforeEach(async () => {
    const ctx = makeApp({ SITE_DOMAIN: 'entreturno.com.ar', DEFAULT_SITE: undefined, PROXY_SECRET: SECRET });
    await Site.create({
      _id: new mongoose.Types.ObjectId('64b000000000000000000003'),
      slug: 'demo-dos',
      oldSlugs: ['viejo'],
      name: 'Otro consultorio',
    });
    await seed();
    server = await new Promise((resolve) => {
      const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    env = { API_ORIGIN: `http://127.0.0.1:${server.address().port}/` };
  });
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it('cada dirección llega a su consultorio, con la sesión guardada en esa dirección', async () => {
    const site = await viaProxy('https://demo.entreturno.com.ar/api/public/site');
    expect(await site.json()).toMatchObject({ slug: 'demo', url: 'https://demo.entreturno.com.ar' });
    const other = await viaProxy('https://viejo.entreturno.com.ar/api/public/site');
    expect(await other.json()).toMatchObject({ slug: 'demo-dos', url: 'https://demo-dos.entreturno.com.ar' });
    expect((await viaProxy('https://nadie.entreturno.com.ar/api/public/site')).status).toBe(404);

    const login = await viaProxy('https://demo.entreturno.com.ar/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'laura@demo.com', password: SEED_PASSWORD }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie');
    expect(cookie).toMatch(/^entreturno_session=/);
    expect(cookie).not.toMatch(/domain=/i); // queda en la dirección del consultorio y en ninguna otra

    const session = cookie.split(';')[0];
    const me = await viaProxy('https://demo.entreturno.com.ar/api/auth/me', { headers: { Cookie: session } });
    expect((await me.json()).user.email).toBe('laura@demo.com');
    const elsewhere = await viaProxy('https://demo-dos.entreturno.com.ar/api/auth/me', {
      headers: { Cookie: session },
    });
    expect(elsewhere.status).toBe(401);
  });

  it('el navegador no puede hacerse pasar por el proxy ni elegir otra dirección', async () => {
    // Directo al servidor, sin pasar por el proxy: no hay consultorio.
    const direct = await fetch(`${env.API_ORIGIN}api/public/site`, {
      headers: {
        'X-Site-Host': 'demo.entreturno.com.ar',
        'X-Proxy-Secret': 'cualquier-cosa-inventada-por-el-navegador',
      },
    });
    expect(direct.status).toBe(404);
    // Por el proxy, lo que el navegador diga en esas cabeceras se pisa.
    const lied = await viaProxy('https://demo.entreturno.com.ar/api/public/site', {
      headers: {
        'X-Site-Host': 'demo-dos.entreturno.com.ar',
        'X-Proxy-Secret': 'inventado',
        'X-Client-Ip': '9.9.9.9',
      },
    });
    expect((await lied.json()).slug).toBe('demo');
  });

  it('las vueltas las sigue el navegador y, sin configurar, avisa en vez de romperse', async () => {
    const back = await viaProxy(
      'https://demo.entreturno.com.ar/api/payments/mp/oauth/return?state=inventado',
    );
    expect(back.status).toBe(400);
    const unset = await onRequest({
      request: new Request('https://demo.entreturno.com.ar/api/health'),
      env: {},
    });
    expect(unset.status).toBe(503);
    const down = await onRequest({
      request: new Request('https://demo.entreturno.com.ar/api/health'),
      env: { API_ORIGIN: 'http://127.0.0.1:1', PROXY_SECRET: SECRET },
    });
    expect(down.status).toBe(502);
  });
});
