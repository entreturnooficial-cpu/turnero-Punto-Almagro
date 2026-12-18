import crypto from 'node:crypto';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { MpAccount, Reservation, Checkout } from '../src/DAO/mongo/models/index.js';
import { decrypt, encrypt, parseKey } from '../src/utils/crypto.util.js';

const H = (h) => h * 60;
const KEY = 'ab'.repeat(32);
const OAUTH_ENV = {
  MP_CLIENT_ID: '123456',
  MP_CLIENT_SECRET: 'secreto-de-la-app',
  MP_TOKEN_KEY: KEY,
  MP_WEBHOOK_SECRET: 'clave-webhook',
  PUBLIC_API_URL: 'https://api.onzari.test',
};
const CALLBACK = 'https://api.onzari.test/api/payments/mp/oauth/return';

/** Mercado Pago falso para conectar la cuenta. */
function fakeOAuth() {
  let n = 1;
  return {
    exchanges: [],
    refreshes: [],
    failRefresh: null,
    authorizeUrl: ({ state, challenge, redirectUri }) =>
      `https://auth.mercadopago.com.ar/authorization?${new URLSearchParams({ state, code_challenge: challenge, redirect_uri: redirectUri })}`,
    async exchangeCode(p) {
      this.exchanges.push(p);
      return {
        accessToken: 'APP_USR-acceso-1',
        refreshToken: 'TG-renovar-1',
        mpUserId: '777',
        liveMode: true,
        expiresIn: 15552000,
      };
    },
    async refresh(refreshToken) {
      this.refreshes.push(refreshToken);
      if (this.failRefresh) throw Object.assign(new Error('rechazado'), this.failRefresh);
      n++;
      return {
        accessToken: `APP_USR-acceso-${n}`,
        refreshToken: `TG-renovar-${n}`,
        mpUserId: '777',
        liveMode: true,
        expiresIn: 15552000,
      };
    },
    async whoAmI() {
      return { mpUserId: '777', name: 'Yanina Onzari', email: 'yanina@mp.test', siteId: 'MLA' };
    },
  };
}

/** Clientes de cobro falsos: anota con qué pase se creó cada uno. */
function fakeFactory() {
  const tokens = [];
  const factory = (accessToken) => {
    tokens.push(accessToken);
    return {
      async createPreference() {
        return { id: 'pref-1', init_point: 'https://www.mercadopago.com.ar/checkout/pref-1' };
      },
      async getPayment() {
        throw new Error('no se usa');
      },
      async searchPayments() {
        return [];
      },
    };
  };
  return { factory, tokens };
}

async function prepare({ env = OAUTH_ENV, oauth = fakeOAuth(), factory = fakeFactory() } = {}) {
  const ctx = makeApp(env, { mpOAuth: oauth, mpFactory: factory.factory });
  const data = await seed();
  const b2 = String(data.boxes[1]._id);
  const yanina = await loginAs(ctx.app, 'yanina');
  const laura = await loginAs(ctx.app, 'laura');
  const bookMp = () =>
    laura.post('/api/bookings').send({
      boxId: b2,
      dates: ['2026-11-26'],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
    });
  /** Conecta la cuenta como lo hace la administradora: pide la dirección y vuelve con el código. */
  const connect = async () => {
    const { url } = (await yanina.post('/api/payments/mp/account/connect')).body;
    const u = new URL(url);
    const state = u.searchParams.get('state');
    // Real: Mercado Pago vuelve con un código. Simulada: la dirección ya es nuestra vuelta (/oauth/return),
    // que no mira la sesión y manda a la página del consultorio (/oauth/callback), donde se termina de conectar.
    let back = `/api/payments/mp/oauth/callback?code=TG-codigo&state=${state}`;
    if (u.searchParams.get('code')) {
      const next = new URL((await request(ctx.app).get(u.pathname + u.search)).headers.location);
      back = next.pathname + next.search;
    }
    return { url, state, res: await yanina.get(back) };
  };
  return { ctx, oauth, factory, yanina, laura, bookMp, connect };
}

describe('conectar la cuenta de Mercado Pago de la administradora', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('solo la administradora ve y conecta la cuenta', async () => {
    expect((await t.laura.get('/api/payments/mp/account')).status).toBe(403);
    expect((await t.laura.post('/api/payments/mp/account/connect')).status).toBe(403);
    const res = await t.yanina.get('/api/payments/mp/account');
    expect(res.body).toMatchObject({
      mode: 'oauth',
      canConnect: true,
      status: 'sin_conectar',
      account: null,
    });
  });

  it('conecta con PKCE, guarda los pases cifrados y vuelve a Ajustes', async () => {
    const { url, res } = await t.connect();
    expect(url).toContain(`redirect_uri=${encodeURIComponent(CALLBACK)}`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('http://localhost:5173/admin/ajustes?mp=conectada');

    // El verificador que se manda al canjear corresponde al desafío de la dirección.
    const [ex] = t.oauth.exchanges;
    const challenge = new URL(url).searchParams.get('code_challenge');
    expect(crypto.createHash('sha256').update(ex.verifier).digest('base64url')).toBe(challenge);
    expect(ex).toMatchObject({ code: 'TG-codigo', redirectUri: CALLBACK });

    const status = (await t.yanina.get('/api/payments/mp/account')).body;
    expect(status).toMatchObject({
      status: 'conectada',
      account: { name: 'Yanina Onzari', mpUserId: '777', liveMode: true },
    });
    expect(JSON.stringify(status)).not.toMatch(/APP_USR|TG-renovar/);

    const doc = await MpAccount.findOne({ key: 'main' }).lean();
    expect(doc.accessToken).not.toContain('APP_USR');
    expect(decrypt(doc.accessToken, parseKey(KEY))).toBe('APP_USR-acceso-1');
  });

  it('el pedido de conexión sirve una sola vez y tiene que ser de esa sesión', async () => {
    const { state } = await t.connect();
    const again = await t.yanina.get(`/api/payments/mp/oauth/callback?code=TG-otro&state=${state}`);
    expect(again.headers.location).toMatch(/mp=error/);
    const invented = await t.yanina.get('/api/payments/mp/oauth/callback?code=TG-otro&state=inventado');
    expect(invented.headers.location).toMatch(/mp=error&motivo=/);
    expect(t.oauth.exchanges).toHaveLength(1);
  });

  it('si la dueña no autoriza, vuelve a Ajustes con el aviso', async () => {
    const { url } = (await t.yanina.post('/api/payments/mp/account/connect')).body;
    const state = new URL(url).searchParams.get('state');
    const res = await t.yanina.get(`/api/payments/mp/oauth/callback?error=access_denied&state=${state}`);
    expect(new URL(res.headers.location).searchParams.get('motivo')).toMatch(/No se autorizó/);
  });

  it('las reservas se cobran con la cuenta conectada', async () => {
    await t.connect();
    const res = await t.bookMp();
    expect(res.status).toBe(201);
    expect(res.body.checkout.url).toBe('https://www.mercadopago.com.ar/checkout/pref-1');
    expect(t.factory.tokens).toEqual(['APP_USR-acceso-1']);
    expect((await Checkout.findOne().lean()).mpAccount).toBe('777');
  });

  it('renueva el pase cuando está por vencer (al cobrar y con el trabajo diario)', async () => {
    await t.connect();
    // Le queda medio día: se renueva en el momento de cobrar.
    await MpAccount.updateOne({}, { expiresAt: new Date(FIXED_NOW.getTime() + 12 * 3600 * 1000) });
    await t.bookMp();
    expect(t.oauth.refreshes).toEqual(['TG-renovar-1']);
    expect(t.factory.tokens).toEqual(['APP_USR-acceso-2']);

    // Le quedan 20 días: lo renueva el trabajo diario; con 100 días no hace nada.
    await MpAccount.updateOne({}, { expiresAt: new Date(FIXED_NOW.getTime() + 100 * 86400000) });
    expect(await t.ctx.services.jobsService.refreshMpToken()).toBe(false);
    await MpAccount.updateOne({}, { expiresAt: new Date(FIXED_NOW.getTime() + 20 * 86400000) });
    expect(await t.ctx.services.jobsService.refreshMpToken()).toBe(true);
    const doc = await MpAccount.findOne().lean();
    expect(decrypt(doc.refreshToken, parseKey(KEY))).toBe('TG-renovar-3');
  });

  it('si Mercado Pago no renueva el pase, la cuenta queda caída, avisa y no se reserva por MP', async () => {
    await t.connect();
    t.oauth.failRefresh = { status: 400, code: 'invalid_grant' };
    await MpAccount.updateOne({}, { expiresAt: new Date(FIXED_NOW.getTime() + 3600 * 1000) });
    const res = await t.bookMp();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MP_SIN_CUENTA');
    expect(await Reservation.countDocuments({ method: 'mp', date: '2026-11-26', start: H(8) })).toBe(0);
    expect((await t.yanina.get('/api/payments/mp/account')).body.status).toBe('caida');
    expect(t.ctx.mailer.sent.some((m) => m.subject === 'Volvé a conectar tu Mercado Pago')).toBe(true);

    // Al volver a conectar, se cobra de nuevo.
    t.oauth.failRefresh = null;
    await t.connect();
    expect((await t.bookMp()).status).toBe(201);
  });

  it('desconectar espera a que no haya pagos en curso', async () => {
    await t.connect();
    await t.bookMp(); // abre un pago
    expect((await t.yanina.delete('/api/payments/mp/account')).status).toBe(409);
    // (createdAt es inmutable para Mongoose: se cambia directo en la colección)
    await Checkout.collection.updateMany(
      {},
      { $set: { createdAt: new Date(FIXED_NOW.getTime() - 2 * 3600 * 1000) } },
    );
    expect((await t.yanina.delete('/api/payments/mp/account')).status).toBe(204);
    expect((await t.yanina.get('/api/payments/mp/account')).body.status).toBe('sin_conectar');
  });
});

describe('sin aplicación de Mercado Pago (desarrollo)', () => {
  it('la conexión es simulada y los pagos siguen siendo de prueba', async () => {
    const t = await prepare({ env: {} });
    expect((await t.yanina.get('/api/payments/mp/account')).body).toMatchObject({
      mode: 'simulado',
      canConnect: true,
    });
    const { url, res } = await t.connect();
    expect(url).toContain('code=simulado');
    expect(res.headers.location).toBe('http://localhost:5173/admin/ajustes?mp=conectada');
    const status = (await t.yanina.get('/api/payments/mp/account')).body;
    expect(status).toMatchObject({ status: 'conectada', account: { simulated: true } });
    expect((await t.bookMp()).body.checkout.provider).toBe('simulado');
    expect(t.factory.tokens).toEqual([]);
  });

  it('en producción no hay cuenta simulada ni pagos de prueba', async () => {
    // (en producción la cookie es Secure y supertest va por http: se prueba el service directo)
    const { services } = makeApp(
      { NODE_ENV: 'production' },
      { mpOAuth: fakeOAuth(), mpFactory: fakeFactory().factory },
    );
    const { users } = await seed();
    expect((await services.mpAccountService.status()).canConnect).toBe(false);
    await expect(services.mpAccountService.startConnect(users.yanina)).rejects.toMatchObject({ status: 409 });
    await expect(services.mpAccountService.client()).rejects.toMatchObject({ code: 'MP_SIN_CUENTA' });
  });
});

describe('cifrado de los pases', () => {
  it('descifra lo que cifró y detecta cambios', () => {
    const key = parseKey(KEY);
    const box = encrypt('APP_USR-secreto', key);
    expect(decrypt(box, key)).toBe('APP_USR-secreto');
    const [v, iv, tag, data] = box.split('.');
    const tampered = [v, iv, tag, data.slice(0, -2) + (data.endsWith('A') ? 'B' : 'A') + data.slice(-1)].join(
      '.',
    );
    expect(() => decrypt(tampered, key)).toThrow();
    expect(() => decrypt(box, parseKey('cd'.repeat(32)))).toThrow();
  });
});
