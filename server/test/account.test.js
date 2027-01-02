import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { agent, loginAs, makeApp, seed, SEED_PASSWORD } from './helpers.js';
import { EmailLog, User } from '../src/DAO/mongo/models/index.js';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/utils/logger.util.js';

let ctx;
beforeEach(async () => {
  ctx = makeApp();
  await seed();
});

const userOf = (who) => User.findOne({ email: `${who}@demo.com` });
/** «Verla como profesional»: la sesión de la administradora, mirando como un profesional. */
const asPreview = (r) => r.set('X-Vista', 'profesional');

describe('«Tu cuenta»: el teléfono y el domicilio fiscal (PATCH /auth/me)', () => {
  const change = (who, body) => who.patch('/api/auth/me').send(body);

  it('los cambia ella, y Yani los ve en su ficha', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const res = await change(laura, { phone: ' 11 4444-7777 ', address: ' Calle 123, CABA ' });
    expect(res.status).toBe(200);
    const fresh = { phone: '11 4444-7777', address: 'Calle 123, CABA' };
    expect(res.body.user).toMatchObject({ email: 'laura@demo.com', ...fresh });
    expect((await laura.get('/api/auth/session')).body.user).toMatchObject(fresh);
    const yanina = await loginAs(ctx.app, 'yanina');
    const { user } = (await yanina.get(`/api/users/${res.body.user.id}`)).body;
    expect(user).toMatchObject(fresh);
  });

  it('lo que no manda queda como estaba', async () => {
    await User.updateOne({ email: 'laura@demo.com' }, { address: 'Calle 1' });
    const laura = await loginAs(ctx.app, 'laura');
    await change(laura, { phone: '11 4444-7777' });
    expect(await userOf('laura')).toMatchObject({ phone: '11 4444-7777', address: 'Calle 1' });
    const { phone } = (await change(laura, { address: 'Calle 2' })).body.user;
    expect(phone).toBe('11 4444-7777');
    expect((await change(laura, {})).status).toBe(200);
  });

  it('dice qué está mal, y no guarda nada', async () => {
    const before = await userOf('laura');
    const laura = await loginAs(ctx.app, 'laura');
    for (const [body, message] of [
      [{ phone: '4444-777' }, 'Revisá el teléfono: tiene que tener al menos 8 números.'],
      [{ phone: '  ' }, 'Completá tu teléfono.'],
      [{ phone: '1'.repeat(41) }, 'Acortá tu teléfono: entran hasta 40 letras.'],
      [{ address: ' ' }, 'Completá tu domicilio fiscal.'],
      [{ address: 'x'.repeat(201) }, 'Acortá tu domicilio fiscal: entran hasta 200 letras.'],
      [{ phone: 'corto', address: 'Calle 9' }, 'Revisá el teléfono: tiene que tener al menos 8 números.'],
    ]) {
      const res = await change(laura, body);
      expect([res.status, res.body.error.message]).toEqual([400, message]);
    }
    expect(await userOf('laura')).toMatchObject({ phone: before.phone, address: before.address });
  });

  it('nada más que esos dos datos: ni el nombre, ni la CUIT, ni su estado o su precio', async () => {
    const before = (await userOf('carolina')).toJSON();
    const carolina = await loginAs(ctx.app, 'carolina');
    for (const extra of [
      { name: 'Otra' },
      { email: 'otra@demo.com' },
      { cuit: '20123456786' },
      { role: 'admin' },
      { status: 'aprobado' },
      { agreedPrice: 1 },
      { password: 'otra-clave-1' },
    ])
      expect((await change(carolina, { phone: '11 4444-7777', ...extra })).status).toBe(400);
    expect((await userOf('carolina')).toJSON()).toEqual(before);
  });

  it('con la cuenta en cualquier estado', async () => {
    for (const status of ['pendiente', 'aprobado', 'suspendido', 'rechazado']) {
      await User.updateOne({ email: 'laura@demo.com' }, { status, phone: '' });
      const laura = await loginAs(ctx.app, 'laura');
      expect((await change(laura, { phone: '11 4444-7777' })).status).toBe(200);
      expect(await userOf('laura')).toMatchObject({ status, phone: '11 4444-7777' });
    }
  });

  it('es de las profesionales: ni la administradora, ni mirando como una, ni sin sesión', async () => {
    const body = { phone: '11 4444-7777' };
    const yanina = await loginAs(ctx.app, 'yanina');
    expect((await change(yanina, body)).status).toBe(403);
    expect((await asPreview(change(yanina, body))).status).toBe(403);
    expect((await change(request(ctx.app), body)).status).toBe(401);
    expect(await User.countDocuments({ phone: body.phone })).toBe(0);
  });
});

describe('«Tu cuenta»: cambiar la contraseña (POST /auth/password)', () => {
  const NEW = 'otraClave123';
  const change = (who, body = {}) =>
    who.post('/api/auth/password').send({ current: SEED_PASSWORD, password: NEW, ...body });
  const login = (who, password) =>
    request(ctx.app)
      .post('/api/auth/login')
      .send({ email: `${who}@demo.com`, password });
  const isIn = async (who) => (await who.get('/api/auth/me')).status === 200;
  const mails = (who) =>
    ctx.mailer.to(`${who}@demo.com`).filter((m) => m.subject === 'Cambiaste tu contraseña');
  const wrong = [400, 'La contraseña actual no es esa.'];
  const said = (res) => [res.status, res.body.error?.message];

  it('sabiendo la actual: esta sesión sigue, las otras se cierran, y le llega un mail', async () => {
    const here = await loginAs(ctx.app, 'laura');
    const phone = await loginAs(ctx.app, 'laura');
    const other = await loginAs(ctx.app, 'martin');
    const res = await change(here);
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie'][0]).toMatch(/^onzari_session=.*HttpOnly/);
    expect(res.body.user.email).toBe('laura@demo.com');
    expect([await isIn(here), await isIn(phone), await isIn(other)]).toEqual([true, false, true]);
    expect((await login('laura', SEED_PASSWORD)).status).toBe(401);
    expect((await login('laura', NEW)).status).toBe(200);
    expect((await login('martin', SEED_PASSWORD)).status).toBe(200);
    await vi.waitFor(() => expect(mails('laura')).toHaveLength(1));
  });

  it('si la actual no es esa no cambia nada, y no se confunde con una sesión vencida (400, no 401)', async () => {
    const here = await loginAs(ctx.app, 'laura');
    const phone = await loginAs(ctx.app, 'laura');
    const before = await userOf('laura').select('+passwordHash +tokenVersion');
    const res = await change(here, { current: 'no-me-acuerdo' });
    expect(said(res)).toEqual(wrong);
    expect(res.headers['set-cookie']).toBeUndefined();
    const { passwordHash, tokenVersion } = await userOf('laura').select('+passwordHash +tokenVersion');
    expect({ passwordHash, tokenVersion }).toEqual({
      passwordHash: before.passwordHash,
      tokenVersion: before.tokenVersion,
    });
    expect([await isIn(here), await isIn(phone)]).toEqual([true, true]);
    expect(mails('laura')).toHaveLength(0);
  });

  it('la nueva tiene que tener 8 caracteres y ser distinta', async () => {
    const here = await loginAs(ctx.app, 'laura');
    for (const [body, message] of [
      [{ password: 'corta' }, 'La contraseña tiene que tener al menos 8 caracteres.'],
      [{ password: undefined }, 'Ingresá una contraseña.'],
      [{ current: '' }, 'Ingresá tu contraseña actual.'],
      [{ current: undefined }, 'Ingresá tu contraseña actual.'],
      [{ password: SEED_PASSWORD }, 'La contraseña nueva tiene que ser distinta de la actual.'],
      // Con la actual mal puesta, no le dice si la otra es la suya.
      [{ current: 'no-me-acuerdo', password: 'no-me-acuerdo' }, 'La contraseña actual no es esa.'],
    ])
      expect(said(await change(here, body))).toEqual([400, message]);
    expect((await change(here, { role: 'admin' })).status).toBe(400);
    expect((await login('laura', SEED_PASSWORD)).status).toBe(200);
  });

  it('también la administradora (el mail no la manda a hablar con ella misma) y quien espera la aprobación', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    expect((await change(yanina)).status).toBe(200);
    await vi.waitFor(() => expect(mails('yanina')).toHaveLength(1));
    expect(mails('yanina')[0].text).not.toMatch(/administración/);
    expect(mails('yanina')[0].text).toMatch(/«¿Olvidaste tu contraseña\?»/);
    expect((await change(await loginAs(ctx.app, 'carolina'))).status).toBe(200);
    await vi.waitFor(() => expect(mails('carolina')).toHaveLength(1));
    expect(mails('carolina')[0].text).toMatch(/comunicate enseguida con la administración/);
  });

  it('en «Verla como profesional» no se cambia la de la administradora, y sin sesión tampoco', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    expect((await asPreview(change(yanina))).status).toBe(403);
    expect((await change(request(ctx.app))).status).toBe(401);
    expect((await login('yanina', SEED_PASSWORD)).status).toBe(200);
  });

  it('el link para restablecerla que había pedido antes deja de servir', async () => {
    await request(ctx.app).post('/api/auth/forgot').send({ email: 'laura@demo.com' });
    const token = ctx.mailer
      .to('laura@demo.com')
      .at(-1)
      .text.match(/token=([\w-]+)/)[1];
    await change(await loginAs(ctx.app, 'laura'));
    const res = await request(ctx.app).post('/api/auth/reset').send({ token, password: 'tercera123' });
    expect(res.status).toBe(400);
    expect((await login('laura', NEW)).status).toBe(200);
  });

  it('dos cambios a la vez con la misma contraseña actual: vale uno solo, y el otro se entera', async () => {
    const [a, b] = [await loginAs(ctx.app, 'laura'), await loginAs(ctx.app, 'laura')];
    const results = await Promise.all([
      change(a, { password: 'la-del-celu-1' }),
      change(b, { password: 'la-de-la-compu-1' }),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const [won, lost] = results[0].status === 200 ? [a, b] : [b, a];
    expect([await isIn(won), await isIn(lost)]).toEqual([true, false]);
    const works = await Promise.all(
      ['la-del-celu-1', 'la-de-la-compu-1'].map(async (p) => (await login('laura', p)).status),
    );
    expect(works).toEqual(results.map((r) => (r.status === 200 ? 200 : 401)));
  });

  it.each([
    ['no se pudo mandar', () => Promise.reject(new Error('se cortó'))],
    ['tarda', () => new Promise(() => {})], // contesta sin esperarlo: hasta entonces sigue con la cookie de antes
  ])('si el mail %s, igual quedó cambiada y sigue adentro', async (_how, notify) => {
    vi.spyOn(ctx.services.notifier, 'notify').mockImplementation(notify);
    const here = await loginAs(ctx.app, 'laura');
    expect((await change(here)).status).toBe(200);
    expect(await isIn(here)).toBe(true);
    expect((await login('laura', NEW)).status).toBe(200);
  });

  it('la contraseña no sale en la respuesta ni queda en el registro de mails', async () => {
    const res = await change(await loginAs(ctx.app, 'laura'));
    const logs = await vi.waitFor(async () => {
      const found = await EmailLog.find({ to: 'laura@demo.com' });
      expect(found).not.toHaveLength(0);
      return found;
    });
    for (const text of [JSON.stringify(res.body), JSON.stringify(logs)])
      expect(text).not.toMatch(new RegExp(`${NEW}|${SEED_PASSWORD}|passwordHash|tokenVersion|\\$2[aby]\\$`));
  });

  it('tiene el mismo límite de intentos que Ingresar, y se cuentan juntos', async () => {
    // Como en producción: 20 cada 15 minutos (en las pruebas el límite es más alto).
    const app = createApp({
      env: { ...ctx.env, isTest: false },
      logger: createLogger(ctx.env),
      services: ctx.services,
    });
    const laura = agent(app);
    const enter = () =>
      laura.post('/api/auth/login').send({ email: 'laura@demo.com', password: SEED_PASSWORD });
    expect((await enter()).status).toBe(200);
    for (let i = 0; i < 19; i++) expect((await change(laura, { current: '' })).status).toBe(400);
    const res = await change(laura);
    expect(said(res)).toEqual([429, 'Demasiados intentos. Esperá unos minutos y probá de nuevo.']);
    expect((await enter()).status).toBe(429);
    expect((await laura.get('/api/auth/me')).status).toBe(200); // adentro sigue estando
  });
});

describe('la administradora corrige el teléfono de alguien', () => {
  it('con la misma regla que al registrarse, y sin tocar lo demás', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const before = await userOf('laura');
    const save = (body) => yanina.patch(`/api/users/${before.id}/profile`).send(body);
    const res = await save({ phone: ' 11 4444-7777 ' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      phone: '11 4444-7777',
      cuit: before.cuit,
      address: before.address,
      agreedPrice: before.agreedPrice,
    });
    for (const [phone, message] of [
      ['4444-777', 'Revisá el teléfono: tiene que tener al menos 8 números.'],
      ['', 'Completá el teléfono.'],
      ['1'.repeat(41), 'Acortá el teléfono: entran hasta 40 letras.'],
    ])
      expect(said(await save({ phone }))).toEqual([400, message]);
    expect((await userOf('laura')).phone).toBe('11 4444-7777');
    // Lo que manda la página de antes, sin el teléfono, sigue andando.
    const old = { cuit: '27-12345678-0', ivaCondition: 'monotributo', address: 'Calle 5' };
    expect((await save(old)).body.user).toMatchObject({ phone: '11 4444-7777', address: 'Calle 5' });
  });
  const said = (res) => [res.status, res.body.error?.message];
});
