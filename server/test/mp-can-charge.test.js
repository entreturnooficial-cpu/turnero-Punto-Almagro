import { describe, it, expect } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Checkout, MpAccount } from '../src/DAO/mongo/models/index.js';
import { encrypt, parseKey } from '../src/utils/crypto.util.js';

const H = (h) => h * 60;
const KEY = 'ab'.repeat(32);
const OAUTH = { MP_CLIENT_ID: '123456', MP_CLIENT_SECRET: 'secreto-de-la-app', MP_TOKEN_KEY: KEY };
const PROD = { NODE_ENV: 'production' };
const factory = () => ({
  createPreference: async () => ({ id: 'pref-1', init_point: 'https://mp.test/checkout' }),
});
const appWith = (env) => makeApp(env, { mpOAuth: {}, mpFactory: factory });

/** La cuenta que conectó la administradora. */
const connected = (over = {}) =>
  MpAccount.create({
    status: 'conectada',
    mpUserId: '777',
    name: 'Yanina Onzari',
    accessToken: encrypt('APP_USR-1', parseKey(KEY)),
    expiresAt: new Date(FIXED_NOW.getTime() + 100 * 86_400_000),
    ...over,
  });

describe('si se puede cobrar: lo que dice la cuenta es lo que pasa al reservar', () => {
  it.each([
    ['en producción, sin conectar', { ...PROD, ...OAUTH }, null, false],
    ['en producción, conectada', { ...PROD, ...OAUTH }, {}, true],
    ['en producción, con la conexión caída', { ...PROD, ...OAUTH }, { status: 'caida' }, false],
    ['en producción, con una cuenta de mentira', { ...PROD, ...OAUTH }, { simulated: true }, false],
    ['en producción, sin la aplicación de Mercado Pago', PROD, null, false],
    ['con una cuenta fija en el servidor', { ...PROD, ...OAUTH, MP_ACCESS_TOKEN: 'TEST-1' }, null, true],
    ['con pagos simulados', {}, null, true],
    ['con pagos simulados y la cuenta de prueba', {}, { simulated: true }, true],
  ])('%s', async (_name, env, account, expected) => {
    const { mpAccountService } = appWith(env).services;
    if (account) await connected(account);
    expect((await mpAccountService.status()).canCharge).toBe(expected);
    const works = await mpAccountService.client().then(
      () => true,
      (err) => err.code,
    );
    expect(works).toBe(expected || 'MP_SIN_CUENTA');
  });
});

describe('el mail de un turno que ya pasó y quedó debiendo', () => {
  it.each([
    ['conectada, manda a pagarlo por Mercado Pago', {}, 'El saldo lo podés pagar por Mercado Pago'],
    ['caída, a arreglarlo con la administración', { status: 'caida' }, 'El saldo arreglalo con la admin'],
  ])('con la cuenta %s', async (_name, account, text) => {
    const ctx = appWith(OAUTH);
    const { boxes, users } = await seed();
    await connected(account);
    const yanina = await loginAs(ctx.app, 'yanina');
    const res = await yanina.post('/api/bookings/admin').send({
      tenantId: String(users.laura._id),
      boxId: String(boxes[0]._id),
      date: '2026-11-24',
      start: H(8),
      end: H(12),
      charge: 'sena',
      late: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const [mail] = ctx.mailer.to('laura@demo.com');
    expect(mail.subject).toMatch(/^Anotamos un turno tuyo/);
    expect(mail.text).toContain(text);
  });
});

describe('desconectar con alguien pagando', () => {
  it('dice hasta qué hora hay que esperar, y pasada esa hora deja', async () => {
    const ctx = appWith(OAUTH);
    const data = await seed();
    await connected();
    const yanina = await loginAs(ctx.app, 'yanina');
    const laura = await loginAs(ctx.app, 'laura');
    const res = await laura.post('/api/bookings').send({
      boxId: String(data.boxes[1]._id),
      dates: ['2026-11-26'],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
    });
    expect(res.body.checkout.url).toBe('https://mp.test/checkout');
    // Abrió el link a las 9:42:35 (createdAt es inmutable para Mongoose: se cambia directo en la colección).
    await Checkout.collection.updateMany({}, { $set: { createdAt: new Date('2026-11-25T12:42:35Z') } });

    const off = await yanina.delete('/api/payments/mp/account');
    expect(off.status).toBe(409);
    expect(off.body.error.message).toBe(
      'Hace menos de una hora alguien empezó a pagar con esta cuenta. Vas a poder desconectarla a las 10:43, si no empieza nadie más.',
    );
    ctx.setNow(new Date('2026-11-25T13:43:00Z'));
    expect((await yanina.delete('/api/payments/mp/account')).status).toBe(204);
  });
});
