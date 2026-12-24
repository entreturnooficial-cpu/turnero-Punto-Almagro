import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, agent, seed, loginAs, SEED_PASSWORD } from './helpers.js';
import { User } from '../src/DAO/mongo/models/index.js';
import { Notification, Consent } from '../src/DAO/mongo/models/index.js';

const nueva = {
  name: 'Paula Herrera',
  email: 'Paula@Ejemplo.com',
  password: 'claveSegura1',
  phone: '11 5555-9999',
  profession: 'Psicóloga',
  cuit: '20-12345678-6',
  ivaCondition: 'monotributo',
  acceptPrivacy: true,
};

describe('auth', () => {
  let ctx;
  beforeEach(async () => {
    ctx = makeApp();
    await seed();
  });

  describe('registro', () => {
    /** Lo que manda la página: con la categoría y la versión del aviso que muestra /public/signup. */
    const body = async (over = {}) => {
      const info = (await request(ctx.app).get('/api/public/signup')).body;
      return { ...nueva, category: info.categories[0].id, privacyVersion: info.privacy.version, ...over };
    };
    const tokenFrom = (mail) => new URL(mail.text.match(/https?:\S+/)[0]).searchParams.get('token');

    it('crea la cuenta pendiente, pide confirmar el mail y recién ahí entra y avisa a la administración', async () => {
      const a = agent(ctx.app);
      const res = await a.post('/api/auth/register').send(await body());
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ pending: true, email: 'paula@ejemplo.com' });
      expect(res.headers['set-cookie']).toBeUndefined();
      const u = await User.findOne({ email: 'paula@ejemplo.com' });
      expect(u).toMatchObject({
        role: 'tenant',
        status: 'pendiente',
        emailVerified: false,
        cuit: '20123456786',
        ivaCondition: 'monotributo',
        // El domicilio no se pide al registrarse: lo carga Yani al facturar, si hace falta.
        address: '',
      });
      expect(await Consent.findOne({ user: u._id })).toMatchObject({ version: 1 });

      const [mail] = ctx.mailer.to('paula@ejemplo.com');
      expect(mail.subject).toBe('Confirmá tu mail');
      expect(ctx.mailer.to('yanina@demo.com')).toHaveLength(0);
      const login = await a.post('/api/auth/login').send({ email: nueva.email, password: nueva.password });
      expect(login.status).toBe(403);
      expect(login.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      const ok = await a.post('/api/auth/confirm').send({ token: tokenFrom(mail) });
      expect(ok.status).toBe(200);
      expect(ok.headers['set-cookie'][0]).toMatch(/entreturno_session=.*HttpOnly/);
      expect((await a.get('/api/auth/me')).body.user.status).toBe('pendiente');
      expect(ctx.mailer.to('paula@ejemplo.com').map((m) => m.subject)).toContain('Recibimos tu solicitud');
      expect(ctx.mailer.to('yanina@demo.com')[0].subject).toBe('Nueva solicitud de acceso: Paula Herrera');
      // El link sirve una sola vez.
      expect((await a.post('/api/auth/confirm').send({ token: tokenFrom(mail) })).status).toBe(400);
    });

    it('guarda la contraseña hasheada', async () => {
      await request(ctx.app)
        .post('/api/auth/register')
        .send(await body());
      const u = await User.findOne({ email: 'paula@ejemplo.com' }).select('+passwordHash');
      expect(u.passwordHash).not.toBe(nueva.password);
      expect(u.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    });

    it('con un mail que ya tiene cuenta responde lo mismo y no manda nada', async () => {
      const res = await request(ctx.app)
        .post('/api/auth/register')
        .send(await body({ email: 'LAURA@demo.com' }));
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ pending: true, email: 'laura@demo.com' });
      expect(ctx.mailer.sent).toHaveLength(0);
    });

    it('si no se cobra por categoría, se registra sin elegir ninguna', async () => {
      const yanina = await loginAs(ctx.app, 'yanina');
      await yanina.patch('/api/settings').send({ priceByCategory: false });
      const { privacy } = (await request(ctx.app).get('/api/public/signup')).body;
      const res = await request(ctx.app)
        .post('/api/auth/register')
        .send({ ...nueva, privacyVersion: privacy.version });
      expect(res.status).toBe(201);
      expect((await User.findOne({ email: 'paula@ejemplo.com' })).category).toBeUndefined();
    });

    it('valida los datos con mensajes en castellano', async () => {
      const send = async (over) =>
        (
          await request(ctx.app)
            .post('/api/auth/register')
            .send(await body(over))
        ).body.error.message;
      expect(await send({ password: 'corta' })).toBe('La contraseña tiene que tener al menos 8 caracteres.');
      expect(await send({ email: 'no-es-mail' })).toBe('Ingresá un mail válido.');
      expect(await send({ cuit: '20123456780' })).toMatch(/Revisá la CUIT/);
      expect(await send({ acceptPrivacy: false })).toMatch(/aviso de datos personales/);
      expect(await send({ category: undefined })).toBe('Elegí en qué categoría entrás.');
      expect(await send({ privacyVersion: 7 })).toMatch(/cambió recién/);
    });

    it('no deja elegir rol ni estado desde el registro', async () => {
      await request(ctx.app)
        .post('/api/auth/register')
        .send(await body({ role: 'admin', status: 'aprobado' }));
      expect(await User.findOne({ email: 'paula@ejemplo.com' })).toMatchObject({
        role: 'tenant',
        status: 'pendiente',
      });
    });

    it('"Mandarlo de nuevo" manda otro link (y responde igual si el mail no existe)', async () => {
      await request(ctx.app)
        .post('/api/auth/register')
        .send(await body());
      const res = await request(ctx.app).post('/api/auth/resend-confirmation').send({ email: nueva.email });
      expect(res.status).toBe(200);
      const mails = ctx.mailer.to('paula@ejemplo.com');
      expect(mails).toHaveLength(2);
      expect(
        (
          await request(ctx.app)
            .post('/api/auth/confirm')
            .send({ token: tokenFrom(mails[0]) })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(ctx.app)
            .post('/api/auth/confirm')
            .send({ token: tokenFrom(mails[1]) })
        ).status,
      ).toBe(200);
      const none = await request(ctx.app)
        .post('/api/auth/resend-confirmation')
        .send({ email: 'nadie@x.com' });
      expect(none.body.message).toBe(res.body.message);
    });
  });

  describe('login y sesión', () => {
    it('ingresa con mail y contraseña', async () => {
      const a = agent(ctx.app);
      const res = await a
        .post('/api/auth/login')
        .send({ email: ' Laura@demo.com ', password: SEED_PASSWORD });
      expect(res.status).toBe(200);
      expect(res.body.user.name).toBe('Laura Gómez');
      expect((await a.get('/api/auth/me')).body.user.email).toBe('laura@demo.com');
    });

    it('da el mismo error si el mail no existe o la contraseña está mal', async () => {
      const mal = await request(ctx.app)
        .post('/api/auth/login')
        .send({ email: 'laura@demo.com', password: 'otra-clave' });
      const nadie = await request(ctx.app)
        .post('/api/auth/login')
        .send({ email: 'nadie@demo.com', password: 'otra-clave' });
      expect(mal.status).toBe(401);
      expect(nadie.status).toBe(401);
      expect(mal.body.error.message).toBe(nadie.body.error.message);
    });

    it('sin sesión /me da 401', async () => {
      const res = await request(ctx.app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('/session dice quién está logueado, o null sin error', async () => {
      const anon = await request(ctx.app).get('/api/auth/session');
      expect(anon.status).toBe(200);
      expect(anon.body.user).toBeNull();
      const a = await loginAs(ctx.app, 'laura');
      expect((await a.get('/api/auth/session')).body.user.email).toBe('laura@demo.com');
      const fake = await request(ctx.app)
        .get('/api/auth/session')
        .set('Cookie', 'onzari_session=abc.def.ghi');
      expect(fake.body.user).toBeNull();
    });

    it('rechaza una cookie falsificada', async () => {
      const res = await request(ctx.app).get('/api/auth/me').set('Cookie', 'onzari_session=abc.def.ghi');
      expect(res.status).toBe(401);
    });

    it('logout borra la cookie', async () => {
      const a = await loginAs(ctx.app, 'laura');
      const out = await a.post('/api/auth/logout');
      expect(out.status).toBe(204);
      expect((await a.get('/api/auth/me')).status).toBe(401);
    });

    it('en producción la cookie es Secure', async () => {
      const prod = makeApp({ NODE_ENV: 'production' });
      const res = await request(prod.app)
        .post('/api/auth/login')
        .send({ email: 'laura@demo.com', password: SEED_PASSWORD });
      expect(res.headers['set-cookie'][0]).toMatch(/Secure/);
    });
  });

  describe('recuperar contraseña', () => {
    const linkToken = (mail) => mail.text.match(/token=([\w-]+)/)[1];

    it('manda un link, permite cambiarla una sola vez y cierra las sesiones viejas', async () => {
      const vieja = await loginAs(ctx.app, 'martin');

      const forgot = await request(ctx.app).post('/api/auth/forgot').send({ email: 'martin@demo.com' });
      expect(forgot.status).toBe(200);
      const mail = ctx.mailer.to('martin@demo.com').at(-1);
      expect(mail.subject).toBe('Restablecé tu contraseña');
      expect(mail.text).toContain('http://localhost:5173/restablecer?token=');
      const token = linkToken(mail);

      const nuevaSesion = agent(ctx.app);
      const reset = await nuevaSesion.post('/api/auth/reset').send({ token, password: 'otraClave123' });
      expect(reset.status).toBe(200);
      expect((await nuevaSesion.get('/api/auth/me')).status).toBe(200);
      expect((await vieja.get('/api/auth/me')).status).toBe(401);

      const login = await request(ctx.app)
        .post('/api/auth/login')
        .send({ email: 'martin@demo.com', password: 'otraClave123' });
      expect(login.status).toBe(200);

      const otraVez = await request(ctx.app).post('/api/auth/reset').send({ token, password: 'tercera123' });
      expect(otraVez.status).toBe(400);
    });

    it('responde igual aunque el mail no exista y no manda nada', async () => {
      const res = await request(ctx.app).post('/api/auth/forgot').send({ email: 'nadie@demo.com' });
      expect(res.status).toBe(200);
      expect(ctx.mailer.sent).toHaveLength(0);
    });

    it('rechaza un link vencido', async () => {
      await request(ctx.app).post('/api/auth/forgot').send({ email: 'sofia@demo.com' });
      const token = linkToken(ctx.mailer.to('sofia@demo.com').at(-1));
      await User.updateOne({ email: 'sofia@demo.com' }, { resetTokenExpires: new Date(Date.now() - 1000) });
      const res = await request(ctx.app).post('/api/auth/reset').send({ token, password: 'otraClave123' });
      expect(res.status).toBe(400);
    });
  });

  it('cada aviso queda también en la campanita', async () => {
    const info = (await request(ctx.app).get('/api/public/signup')).body;
    await request(ctx.app)
      .post('/api/auth/register')
      .send({ ...nueva, category: info.categories[0].id, privacyVersion: info.privacy.version });
    const paula = await User.findOne({ email: 'paula@ejemplo.com' });
    expect(await Notification.countDocuments({ user: paula._id })).toBe(1);
  });
});
