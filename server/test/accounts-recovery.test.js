import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { loginAs, makeApp, seed } from './helpers.js';
import { EmailLog, User } from '../src/DAO/mongo/models/index.js';

const PAULA = {
  name: 'Paula Herrera',
  email: 'paula@ejemplo.com',
  password: 'clave-segura',
  phone: '11 5555-0000',
  profession: 'Kinesióloga',
  cuit: '20-12345678-6',
  ivaCondition: 'monotributo',
  acceptPrivacy: true,
};
const tokenIn = (mail) => new URL(mail.text.match(/https?:\S+/)[0]).searchParams.get('token');

describe('cuentas: los caminos que se cruzan', () => {
  let ctx;
  beforeEach(async () => {
    ctx = makeApp();
    await seed();
  });
  const post = (path, body, who = request(ctx.app)) => who.post(`/api/auth${path}`).send(body);
  async function signUp(over = {}) {
    const { privacy } = (await request(ctx.app).get('/api/public/signup')).body;
    return post('/register', { ...PAULA, privacyVersion: privacy.version, ...over });
  }
  const login = (password = PAULA.password) => post('/login', { email: PAULA.email, password });
  const mails = (subject) => ctx.mailer.to(PAULA.email).filter((m) => m.subject === subject);
  const toOwner = () => ctx.mailer.to('yanina@demo.com').filter((m) => /^Nueva solicitud/.test(m.subject));

  it('si vuelve a tocar el link de confirmar, se le dice que ya está confirmado', async () => {
    await signUp();
    const token = tokenIn(mails('Confirmá tu mail')[0]);
    expect((await post('/confirm', { token })).status).toBe(200);
    const again = await post('/confirm', { token });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_CONFIRMED');
    expect(again.headers['set-cookie']).toBeUndefined(); // ya no sirve para entrar
    expect((await post('/confirm', { token: 'x'.repeat(40) })).status).toBe(400);
  });

  it('recuperar la contraseña sin haber confirmado el mail también lo confirma, y se avisa a la administración', async () => {
    await signUp();
    await post('/forgot', { email: PAULA.email });
    const reset = await post('/reset', {
      token: tokenIn(mails('Restablecé tu contraseña')[0]),
      password: 'otra-clave-1',
    });
    expect(reset.status).toBe(200);
    expect(toOwner()).toHaveLength(1);
    expect((await login('otra-clave-1')).status).toBe(200); // antes entraba una vez y después nunca más
  });

  it('si ya la aprobaron, al confirmar el mail no salen avisos de una solicitud nueva', async () => {
    await signUp();
    const user = await User.findOne({ email: PAULA.email });
    const yanina = await loginAs(ctx.app, 'yanina');
    await yanina.patch(`/api/users/${user._id}/status`).send({ status: 'aprobado' });
    expect((await post('/confirm', { token: tokenIn(mails('Confirmá tu mail')[0]) })).status).toBe(200);
    expect(mails('Recibimos tu solicitud')).toHaveLength(0);
    expect(toOwner()).toHaveLength(0);
  });

  it('si pide acceso otra vez sin haber confirmado, no cambia nada y el mail se lo explica', async () => {
    await signUp();
    const res = await signUp({ password: 'la-de-otra-1', phone: '11 4444-9999', name: 'Otra Persona' });
    expect(res.status).toBe(201); // lo mismo que si no tuviera cuenta
    const [second] = mails('Confirmá tu mail').filter((m) => /Ya habías pedido acceso/.test(m.text));
    expect(second.text).toMatch(/Hola Paula Herrera:[^]*la contraseña que pusiste la primera vez/);
    expect((await post('/confirm', { token: tokenIn(second) })).status).toBe(200);
    // Alguien que solo sabía el mail no le puso su contraseña ni su teléfono.
    expect((await login('la-de-otra-1')).status).toBe(401);
    expect((await login()).status).toBe(200);
    expect(await User.find({ email: PAULA.email })).toMatchObject([{ phone: PAULA.phone, name: PAULA.name }]);
    // Con la cuenta confirmada, pedirlo de nuevo no manda nada.
    const sent = ctx.mailer.to(PAULA.email).length;
    await signUp({ password: 'la-tercera-1' });
    expect(ctx.mailer.to(PAULA.email)).toHaveLength(sent);
  });

  it('dice qué está mal: largo, teléfono incompleto, CUIT de ceros', async () => {
    const error = async (over) => (await signUp(over)).body.error.message;
    expect(await error({ phone: '11 5555-5555 (solo WhatsApp, después de las 18 hs)' })).toBe(
      'Acortá tu teléfono: entran hasta 40 letras.',
    );
    expect(await error({ phone: 'no tengo' })).toMatch(/al menos 8 números/);
    expect(await error({ cuit: '00-00000000-0' })).toMatch(/Revisá la CUIT/);
  });

  it('en el registro de mails no quedan los links para entrar a una cuenta', async () => {
    await post('/forgot', { email: 'laura@demo.com' });
    const log = await EmailLog.findOne({ to: 'laura@demo.com' }).sort({ createdAt: -1 });
    expect(log.body).toMatch(/\/restablecer\?token=…/);
    expect(tokenIn(ctx.mailer.to('laura@demo.com').at(-1))).toMatch(/^[\w-]{40,}$/); // el que le llega, entero
  });

  it('la sesión se renueva mientras se usa', async () => {
    const user = await User.findOne({ email: 'laura@demo.com' }).select('+tokenVersion');
    const cookie = (daysLeft) => {
      const token = jwt.sign({ sub: String(user._id), v: user.tokenVersion }, ctx.env.JWT_SECRET, {
        expiresIn: `${daysLeft}d`,
      });
      return `onzari_session=${token}`;
    };
    const session = (daysLeft) => request(ctx.app).get('/api/auth/session').set('Cookie', cookie(daysLeft));
    expect((await session(6)).headers['set-cookie']).toBeUndefined();
    const old = await session(2);
    expect(old.body.user.email).toBe('laura@demo.com');
    const { exp } = jwt.decode(old.headers['set-cookie'][0].match(/onzari_session=([^;]+)/)[1]);
    expect(exp * 1000 - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);
  });

  it('la CUIT y el domicilio de la administradora no le llegan a cualquiera que tenga cuenta', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    await yanina.patch('/api/settings').send({ billing: { cuit: '20123456786', address: 'Calle 1' } });
    expect((await yanina.get('/api/settings')).body.settings.billing).toMatchObject({ cuit: '20123456786' });
    const { settings } = (await (await loginAs(ctx.app, 'laura')).get('/api/settings')).body;
    expect(settings.slotHours).toBe(4);
    expect(settings).not.toHaveProperty('billing');
  });

  it('suspendida: puede ver y cancelar lo que ya tenía, pero no moverlo ni reservar', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const [r] = (await laura.get('/api/bookings/mine')).body.reservations.filter((x) => x.upcoming);
    await User.updateOne({ email: 'laura@demo.com' }, { status: 'suspendido' });
    expect((await laura.get('/api/bookings/mine')).status).toBe(200);
    const move = { boxId: r.box.id, date: '2026-12-10', start: r.start, end: r.end };
    expect((await laura.post(`/api/bookings/${r.id}/reschedule`).send(move)).status).toBe(403);
    expect((await laura.post(`/api/bookings/${r.id}/cancel`)).status).toBe(200);
  });
});
