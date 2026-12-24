import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { agent, makeApp } from './helpers.js';
import { Box, Category, Machine, Settings, Site, User } from '../src/DAO/mongo/models/index.js';
import { runInSite, runUnscoped } from '../src/utils/site-context.util.js';

const ENV = { SIGNUP_OWNER: 'socios@ejemplo.com', SITE_URL: 'http://{slug}.localhost:5173' };
const SETUP = {
  subtitle: 'Consultorios en Caballito',
  theme: { color: '#7A2E45', letter: 'clasica' },
  contact: { address: 'Rivadavia 5200', instagram: 'consultoriosur' },
  settings: {
    slotHours: 3,
    openMin: 540,
    closeMin: 1080,
    openDays: [1, 3, 5],
    closedDates: ['2026-12-31'],
    payChoice: 'sena',
    depositPct: 30,
    cancelDays: 2,
    lateRefundPct: 25,
    terms: 'Dejar todo limpio.',
    billing: { cuit: '20123456786' },
  },
  boxes: [
    { name: 'Sala Azul', desc: 'Camilla y lavatorio.', pricePerHour: 9000 },
    { name: 'Sala Verde', desc: '', pricePerHour: 12000 },
  ],
  machines: [{ name: 'Láser', pricePerHour: 15000 }],
};
const WHO = {
  slug: 'consultorio-sur',
  exact: true,
  name: 'Marina Suárez',
  business: 'Consultorio Sur',
  phone: '11 5555-1234',
  email: 'Marina@Ejemplo.com',
  password: 'una-clave-larga',
  setup: SETUP,
};

let ctx;
beforeEach(() => {
  ctx = makeApp(ENV);
});
const start = (over = {}) =>
  request(ctx.app)
    .post('/api/signup/trials')
    .send({ ...WHO, ...over });
const passOf = (url) => new URL(url).hash.slice(1);
/** Entra al panel de esa dirección con el pase del alta, como hace la página. */
async function enterAt(url, app = ctx.app) {
  const a = agent(app);
  const host = new URL(url).host;
  const call = (method, path, body) => a[method](path).set('X-Site-Host', host).send(body);
  const res = await call('post', '/api/auth/pass', { pass: passOf(url) });
  return { call, res };
}

describe('crear la página de un consultorio', () => {
  it('queda como la armó, en la dirección que eligió, y entra sin volver a escribir la contraseña', async () => {
    const res = await start();
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^http:\/\/consultorio-sur\.localhost:5173\/entrar#/);

    const { call, res: entry } = await enterAt(res.body.url);
    expect(entry.body.user).toMatchObject({
      role: 'admin',
      name: 'Marina Suárez',
      email: 'marina@ejemplo.com',
    });
    const { body: site } = await call('get', '/api/public/site');
    expect(site).toMatchObject({
      slug: 'consultorio-sur',
      name: 'Consultorio Sur',
      subtitle: SETUP.subtitle,
      theme: SETUP.theme,
      contact: { ...SETUP.contact, phone: WHO.phone },
    });
    const { settings } = (await call('get', '/api/settings')).body;
    const { billing, ...rest } = SETUP.settings;
    expect(settings).toMatchObject({ ...rest, depositCap: null, pricePerHour: 9000, priceByCategory: false });
    expect(settings.billing.cuit).toBe(billing.cuit);
    expect(settings.privacyText).toMatch(
      /^Responsable de la base de datos: Marina Suárez, con domicilio en Rivadavia 5200/,
    );
    const { boxes } = (await call('get', '/api/boxes')).body;
    expect(boxes.map(({ name, desc, pricePerHour }) => ({ name, desc, pricePerHour }))).toEqual(SETUP.boxes);
    await runInSite(await Site.findOne({ slug: site.slug }).lean(), async () => {
      expect((await Machine.find().lean()).map((m) => [m.name, m.pricePerHour])).toEqual([['Láser', 15000]]);
      expect(await Category.countDocuments()).toBe(1);
    });
    expect((await call('get', '/api/site/plan')).body).toMatchObject({
      state: 'prueba',
      until: '2026-11-28',
      daysLeft: 3,
      prices: { mensual: 24999, anual: 249990 },
    });
  });

  it('le avisa a quien se anotó y a Entreturno, y a nadie más', async () => {
    await start();
    expect(ctx.mailer.sent.map((m) => [m.to, m.subject])).toEqual([
      ['marina@ejemplo.com', 'Tu página ya está lista'],
      ['socios@ejemplo.com', 'Consultorio nuevo en prueba: Consultorio Sur'],
    ]);
    expect(JSON.stringify(ctx.mailer.sent)).not.toMatch(/una-clave-larga|entrar#/);
  });

  it('sin haber armado nada antes, arranca con un box para completar', async () => {
    const res = await start({ setup: undefined });
    expect(res.status).toBe(201);
    const { call } = await enterAt(res.body.url);
    expect((await call('get', '/api/boxes')).body.boxes).toHaveLength(1);
  });

  it('el aviso de datos personales se completa solo con la dirección del consultorio', async () => {
    const setup = { ...SETUP, contact: undefined };
    const { call } = await enterAt((await start({ setup })).body.url);
    const first = async () => (await call('get', '/api/public/privacy')).body.text.split('\n')[0];
    const saves = (address) => call('patch', '/api/site', { contact: { address } });
    const without = 'Responsable de la base de datos: Marina Suárez y mail marina@ejemplo.com.';
    expect(await first()).toBe(without); // nunca se ve «[domicilio]»
    expect((await saves('Rivadavia 5200')).status).toBe(200);
    expect(await first()).toBe(
      'Responsable de la base de datos: Marina Suárez, con domicilio en Rivadavia 5200 y mail marina@ejemplo.com.',
    );
    await saves('');
    expect(await first()).toBe(without);
  });

  it('si la dirección que escribió está ocupada, no da otra; si salió sola del nombre, da una parecida', async () => {
    await start();
    const other = { email: 'otra@ejemplo.com', setup: {} };
    const taken = await start(other);
    expect(taken.status).toBe(409);
    expect(taken.body.error.message).toMatch(/ya es \(o fue\) de otro/);
    const res = await start({ ...other, exact: false });
    expect(res.body.url).toMatch(/^http:\/\/consultorio-sur-2\./);
  });

  it('una prueba por mail: si ya tiene página, le dice que entre', async () => {
    await start();
    const res = await start({ slug: 'otra' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('YA_TIENE_PAGINA');
    expect(await Site.countDocuments({ slug: 'otra' })).toBe(0);
  });

  it('dos toques a la vez crean una sola', async () => {
    const both = await Promise.all([start(), start()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Site.countDocuments({ slug: 'consultorio-sur' })).toBe(1);
  });

  it('si algo falla en el medio, no queda una página rota ni la dirección ocupada', async () => {
    const create = Machine.create;
    Machine.create = () => Promise.reject(new Error('se cayó la base'));
    try {
      expect((await start()).status).toBe(500);
    } finally {
      Machine.create = create;
    }
    expect(await Site.countDocuments({ slug: 'consultorio-sur' })).toBe(0);
    expect(
      await runUnscoped(() => Promise.all([Box, Settings, User].map((m) => m.countDocuments()))),
    ).toEqual([0, 0, 0]);
    expect((await start()).status).toBe(201);
  });

  it('revisa lo que llega: nada raro entra a la página', async () => {
    for (const setup of [
      { ...SETUP, settings: { ...SETUP.settings, slotHours: 8, openMin: 540, closeMin: 600 } },
      { ...SETUP, theme: { color: 'red;background:url(//malo)' } },
      { ...SETUP, boxes: [{ name: 'x', pricePerHour: -1 }] },
      { ...SETUP, brand: '/marcas/puntoalmagro' },
      { ...SETUP, settings: { ...SETUP.settings, privacyText: 'x'.repeat(60) } },
    ]) {
      expect((await start({ setup })).status).toBe(400);
    }
    expect((await start({ password: 'corta' })).status).toBe(400);
    expect((await start({ slug: 'mercado-pago' })).status).toBe(409);
    expect((await start({ slug: 'agenda' })).status).toBe(400);
    expect(await Site.countDocuments()).toBe(1); // solo el de las pruebas
  });

  it('a un robot le contesta como si nada, y no crea ninguna', async () => {
    const res = await start({ website: 'https://spam.example' });
    expect(res.status).toBe(201);
    expect(await Site.countDocuments()).toBe(1);
  });

  it('sin SIGNUP_OWNER no se puede anotar nadie', async () => {
    ctx = makeApp({ SITE_URL: ENV.SITE_URL });
    expect((await start()).status).toBe(404);
  });
});

describe('la dirección', () => {
  const check = async (slug) => (await request(ctx.app).get('/api/signup/address').query({ slug })).body;

  it('dice si está libre y, si no, propone otra', async () => {
    expect(await check('consultorio-sur')).toEqual({ free: true });
    await start();
    expect(await check('consultorio-sur')).toMatchObject({ free: false, similar: 'consultorio-sur-2' });
  });

  it('también le pregunta a la Agenda, que usa el mismo dominio; si no contesta, no la da', async () => {
    let down = false;
    const agendaFetch = async (url) => {
      if (down) throw new Error('caída');
      return Response.json({ free: new URL(url).searchParams.get('slug') !== 'marina' });
    };
    ctx = makeApp({ ...ENV, AGENDA_URL: 'https://agenda.example/' }, { agendaFetch });
    expect(await check('marina')).toMatchObject({ free: false, similar: 'marina-2' });
    expect(await check('sur')).toEqual({ free: true });
    down = true;
    const res = await request(ctx.app).get('/api/signup/address').query({ slug: 'sur' });
    expect(res.status).toBe(503);
    expect((await start()).status).toBe(503);
  });
});

describe('iniciar sesión', () => {
  const enter = (body) => request(ctx.app).post('/api/signup/enter').send(body);

  it('con el mail y la contraseña la lleva a su página', async () => {
    await start();
    const res = await enter({ email: 'marina@ejemplo.com', password: WHO.password });
    expect(res.body.pages).toHaveLength(1);
    expect(res.body.pages[0]).toMatchObject({
      name: 'Consultorio Sur',
      address: 'http://consultorio-sur.localhost:5173',
    });
    expect((await enterAt(res.body.pages[0].url)).res.status).toBe(200);
  });

  it('contesta lo mismo si la contraseña está mal o si no hay ninguna cuenta', async () => {
    await start();
    const wrong = await enter({ email: 'marina@ejemplo.com', password: 'otra-cosa' });
    const nobody = await enter({ email: 'nadie@ejemplo.com', password: 'otra-cosa' });
    expect([wrong.status, nobody.status]).toEqual([401, 401]);
    expect(wrong.body).toEqual(nobody.body);
  });

  it('el pase es de esa página, vence y no sirve de sesión', async () => {
    const { body } = await start();
    const pass = passOf(body.url);
    const at = (host) => request(ctx.app).post('/api/auth/pass').set('X-Site-Host', host).send({ pass });
    expect((await at('demo.localhost')).status).toBe(401);
    expect((await at('consultorio-sur.localhost')).status).toBe(200);
    const asCookie = await request(ctx.app)
      .get('/api/auth/me')
      .set('X-Site-Host', 'consultorio-sur.localhost')
      .set('Cookie', `entreturno_session=${pass}`);
    expect(asCookie.status).toBe(401);
    await runUnscoped(() => User.updateOne({ email: 'marina@ejemplo.com' }, { $inc: { tokenVersion: 1 } }));
    expect((await at('consultorio-sur.localhost')).status).toBe(401); // cambió la contraseña
  });

  it('si no se acuerda la contraseña, le llega un link de su página', async () => {
    await start();
    ctx.mailer.sent.length = 0;
    for (const email of ['marina@ejemplo.com', 'nadie@ejemplo.com']) {
      expect((await request(ctx.app).post('/api/signup/forgot').send({ email })).status).toBe(204);
    }
    expect(ctx.mailer.sent).toHaveLength(1);
    expect(ctx.mailer.sent[0].text).toMatch(/http:\/\/consultorio-sur\.localhost:5173\/restablecer\?token=/);
  });
});

describe('cuando termina la prueba', () => {
  it('avisa una vez antes y una vez después, y deja de tomar reservas nuevas sin borrar nada', async () => {
    const { call } = await enterAt((await start()).body.url);
    const book = () => call('post', '/api/bookings/admin', {});
    const warned = async (date) => {
      ctx.mailer.sent.length = 0;
      ctx.setNow(new Date(`${date}T15:00:00Z`));
      await ctx.services.jobsService.warnPlans();
      await ctx.services.jobsService.warnPlans();
      return ctx.mailer.sent.map((m) => m.to);
    };
    expect(await warned('2026-11-26')).toEqual([]);
    expect(await warned('2026-11-27')).toEqual(['marina@ejemplo.com']);
    expect(await warned('2026-11-28')).toEqual([]);
    expect((await book()).status).toBe(400); // el último día todavía reserva: falla por lo que falta completar
    expect(await warned('2026-11-29')).toEqual(['marina@ejemplo.com', 'socios@ejemplo.com']);
    expect((await book()).body.error).toMatchObject({ code: 'PLAN_TERMINADO' });
    expect((await call('get', '/api/boxes')).body.boxes).toHaveLength(2);
    expect((await call('get', '/api/site/plan')).body).toMatchObject({ state: 'pausado', daysLeft: 0 });

    const { sitesService } = ctx.services;
    await sitesService.setPlan(await sitesService.findBySlug('consultorio-sur'), {
      until: '2026-12-29',
      paid: true,
    });
    expect((await book()).status).toBe(400);
    expect((await call('get', '/api/site/plan')).body.state).toBe('al_dia');
  });

  it('un consultorio sin plan no se termina nunca', async () => {
    ctx.setNow(new Date('2030-01-01T12:00:00Z'));
    expect(await ctx.services.jobsService.warnPlans()).toBe(0);
    expect(ctx.mailer.sent).toEqual([]);
  });
});

describe('cómo se presenta', () => {
  it('se cambia desde Ajustes, solo la administración', async () => {
    const { call } = await enterAt((await start()).body.url);
    const res = await call('patch', '/api/site', {
      name: 'Sur Salud',
      theme: { color: '#1E3A5F' },
      contact: { phone: '11 4444-0000' },
    });
    expect(res.body).toMatchObject({
      name: 'Sur Salud',
      theme: { color: '#1E3A5F', letter: 'clasica' },
      contact: { address: 'Rivadavia 5200', phone: '11 4444-0000' },
    });
    expect((await call('patch', '/api/site', { slug: 'otra' })).status).toBe(400);
    const nobody = await request(ctx.app)
      .patch('/api/site')
      .set('X-Site-Host', 'consultorio-sur.localhost')
      .send({ name: 'X' });
    expect(nobody.status).toBe(401);
  });
});

describe('la foto de la entrada', () => {
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200_000, 7)]);
  const asLink = (buffer) => `data:image/jpeg;base64,${buffer.toString('base64')}`;
  const at = (host, path) => request(ctx.app).get(path).set('X-Site-Host', host);

  it('la que subió en la prueba queda puesta, la ve cualquiera, y se cambia o se saca', async () => {
    const res = await start({ setup: { ...SETUP, cover: asLink(JPG) } });
    expect(res.status).toBe(201);
    const { host } = new URL(res.body.url);
    const first = (await at(host, '/api/public/site')).body.cover;
    expect(first).toMatch(/^[0-9a-f]{8}$/);
    const photo = await at(host, `/api/public/cover?v=${first}`);
    expect(photo.headers['content-type']).toBe('image/jpeg');
    expect(photo.body.equals(JPG)).toBe(true);

    const a = agent(ctx.app);
    await a
      .post('/api/auth/pass')
      .set('X-Site-Host', host)
      .send({ pass: passOf(res.body.url) });
    const send = (file) => a.post('/api/site/cover').set('X-Site-Host', host).attach('file', file, 'x.jpg');
    const changed = await send(JPG);
    expect(changed.status).toBe(200);
    expect(changed.body.cover).not.toBe(first);
    expect((await send(Buffer.from('esto no es una foto'))).status).toBe(400);

    expect((await a.delete('/api/site/cover').set('X-Site-Host', host)).body.cover).toBe('');
    expect((await at(host, '/api/public/cover')).status).toBe(404);
  });

  it('solo la cambia la administración', async () => {
    const { host } = new URL((await start()).body.url);
    const res = await request(ctx.app)
      .post('/api/site/cover')
      .set('X-Site-Host', host)
      .attach('file', JPG, 'x.jpg');
    expect(res.status).toBe(401);
  });

  it('si no es una foto no la acepta, y si no se puede guardar la página se crea igual', async () => {
    expect((await start({ setup: { ...SETUP, cover: 'https://ejemplo.com/x.jpg' } })).status).toBe(400);
    const res = await start({ setup: { ...SETUP, cover: asLink(Buffer.from('no es una foto, es texto')) } });
    expect(res.status).toBe(201);
    expect((await at(new URL(res.body.url).host, '/api/public/site')).body.cover).toBe('');
  });
});
