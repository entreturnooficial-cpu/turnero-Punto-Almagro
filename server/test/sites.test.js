import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { makeApp, seed, loginAs, SEED_PASSWORD, DEFAULT_SITE, FIXED_NOW } from './helpers.js';
import {
  Site,
  User,
  Box,
  Settings,
  Reservation,
  MpAccount,
  Category,
} from '../src/DAO/mongo/models/index.js';
import { runInSite, runUnscoped, setDefaultSite } from '../src/utils/site-context.util.js';
import { seedDatabase } from '../src/seed/seed-database.js';

/*
 * Cada consultorio con su dirección y sus datos. Las pruebas de siempre corren en el consultorio "demo"
 * (setup.js); acá se crea otro, "almagro", y se comprueba que no se mezclan.
 * A la API se le dice por qué dirección se entró con la cabecera X-Site-Host (en producción la manda el proxy).
 */
const OTHER = {
  _id: new mongoose.Types.ObjectId('64b000000000000000000002'),
  slug: 'almagro',
  name: 'Punto Almagro',
  subtitle: 'Consultorios y gabinetes',
  tagline: 'Tu espacio para atender',
  accreditation: 'Habilitado por el Gobierno de la Ciudad de Buenos Aires y el Ministerio de Salud',
  brand: '/marcas/puntoalmagro',
  theme: { color: '', letter: 'moderna' },
  contact: { address: '', phone: '', instagram: '' },
  active: true,
};
const ALMAGRO = 'almagro.localhost:5173';
const H = (h) => h * 60;

const inOther = (fn) => runInSite(OTHER, fn);
const seedOther = () => inOther(() => seedDatabase({ password: SEED_PASSWORD, now: FIXED_NOW }));

/** Un navegador parado en la dirección de "almagro" (guarda sus cookies). */
const almagro = (app) => request.agent(app).set('X-Site-Host', ALMAGRO);

async function loginAlmagro(app, who) {
  const a = almagro(app);
  const res = await a.post('/api/auth/login').send({ email: `${who}@demo.com`, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return a;
}

describe('consultorios', () => {
  let ctx;
  beforeEach(async () => {
    ctx = makeApp();
    await Site.create(OTHER);
    await seed();
    await seedOther();
  });

  describe('la dirección dice de qué consultorio se trata', () => {
    it('cada dirección muestra su consultorio y una que no es de nadie no muestra nada', async () => {
      const demo = await request(ctx.app).get('/api/public/site');
      expect(demo.body).toMatchObject({ slug: 'demo', name: DEFAULT_SITE.name, accreditation: '' });

      // La marca y las habilitaciones del lugar las ve cualquiera: la página las muestra antes de entrar.
      const other = await request(ctx.app).get('/api/public/site').set('X-Site-Host', ALMAGRO);
      expect(other.body).toEqual({
        slug: 'almagro',
        name: 'Punto Almagro',
        subtitle: 'Consultorios y gabinetes',
        tagline: 'Tu espacio para atender',
        accreditation: 'Habilitado por el Gobierno de la Ciudad de Buenos Aires y el Ministerio de Salud',
        brand: '/marcas/puntoalmagro',
        theme: { color: '', letter: 'moderna' },
        cover: '',
        contact: { address: '', phone: '', instagram: '' },
        url: 'http://localhost:5173',
      });

      const nobody = await request(ctx.app).get('/api/public/site').set('X-Site-Host', 'nadie.localhost');
      expect(nobody.status).toBe(404);
      expect(nobody.body.error.code).toBe('SITE_NOT_FOUND');
      // Tampoco deja pasar a nada de adentro.
      expect(
        (await request(ctx.app).get('/api/public/signup').set('X-Site-Host', 'nadie.localhost')).status,
      ).toBe(404);
    });

    it('con el dominio configurado, lee la dirección y arma los enlaces con ella', async () => {
      const t = makeApp({ SITE_DOMAIN: 'Entreturno.com.ar', DEFAULT_SITE: undefined });
      const res = await request(t.app)
        .get('/api/public/site')
        .set('X-Site-Host', 'almagro.entreturno.com.ar');
      expect(res.body).toMatchObject({ slug: 'almagro', url: 'https://almagro.entreturno.com.ar' });
      // Solo un nivel: una dirección "adentro" de otra no es de nadie. Y sin dirección tampoco.
      for (const host of ['x.almagro.entreturno.com.ar', 'entreturno.com.ar', 'almagro.otro.com.ar', '']) {
        expect((await request(t.app).get('/api/public/site').set('X-Site-Host', host)).status).toBe(404);
      }
      // El mail de "olvidé mi contraseña" lleva a la dirección de ese consultorio.
      await request(t.app)
        .post('/api/auth/forgot')
        .set('X-Site-Host', 'almagro.entreturno.com.ar')
        .send({ email: 'laura@demo.com' });
      const [mail] = t.mailer.to('laura@demo.com');
      expect(mail.text).toContain('https://almagro.entreturno.com.ar/restablecer?token=');
      expect(mail.fromName).toBe('Punto Almagro');
    });

    it('con el secreto del proxy, solo se le cree al proxy desde qué dirección se entró', async () => {
      const secret = 'secreto-del-proxy-de-prueba-con-mas-de-32-letras';
      const t = makeApp({ PROXY_SECRET: secret });
      const direct = await request(t.app).get('/api/public/site').set('X-Site-Host', ALMAGRO);
      expect(direct.status).toBe(404);
      const wrong = await request(t.app)
        .get('/api/public/site')
        .set('X-Site-Host', ALMAGRO)
        .set('X-Proxy-Secret', 'otro-secreto-cualquiera-que-no-es-el-de-verdad');
      expect(wrong.status).toBe(404);
      const viaProxy = await request(t.app)
        .get('/api/public/site')
        .set('X-Site-Host', ALMAGRO)
        .set('X-Proxy-Secret', secret);
      expect(viaProxy.body.slug).toBe('almagro');
      // El chequeo de salud no depende de ningún consultorio.
      expect((await request(t.app).get('/api/health')).status).toBe(200);
    });
  });

  describe('los datos de un consultorio no se ven desde otro', () => {
    it('cada uno tiene su gente, sus boxes y sus ajustes', async () => {
      expect(await runUnscoped(() => User.countDocuments())).toBe(10);
      expect(await User.countDocuments()).toBe(5);
      expect(await inOther(() => User.countDocuments())).toBe(5);
      expect(await runUnscoped(() => Settings.countDocuments())).toBe(2);

      const yaniDemo = await loginAs(ctx.app, 'yanina');
      const yaniOther = await loginAlmagro(ctx.app, 'yanina');
      const patched = await yaniOther.patch('/api/settings').send({ pricePerHour: 25000 });
      expect(patched.status).toBe(200);
      expect((await yaniOther.get('/api/settings')).body.settings.pricePerHour).toBe(25000);
      expect((await yaniDemo.get('/api/settings')).body.settings.pricePerHour).toBe(10000);

      const idsDemo = (await yaniDemo.get('/api/users')).body.users.map((u) => u.id);
      const idsOther = (await yaniOther.get('/api/users')).body.users.map((u) => u.id);
      expect(idsDemo.length).toBeGreaterThan(0);
      expect(idsDemo.filter((id) => idsOther.includes(id))).toEqual([]);

      const boxesDemo = (await yaniDemo.get('/api/boxes')).body.boxes.map((b) => b.id);
      const boxesOther = (await yaniOther.get('/api/boxes')).body.boxes.map((b) => b.id);
      expect(boxesDemo).toHaveLength(3);
      expect(boxesDemo.filter((id) => boxesOther.includes(id))).toEqual([]);
      // Lo que ve la página no trae el dato interno del consultorio.
      expect(JSON.stringify((await yaniDemo.get('/api/boxes')).body)).not.toContain('"site"');
    });

    it('lo de otro consultorio no se puede leer, cambiar ni reservar aunque se sepa su identificador', async () => {
      const yaniDemo = await loginAs(ctx.app, 'yanina');
      const lauraDemo = await loginAs(ctx.app, 'laura');
      const otherUser = await inOther(() => User.findOne({ email: 'laura@demo.com' }));
      const otherBox = await inOther(() => Box.findOne({ name: 'Box 1' }));
      const otherRes = await inOther(() => Reservation.findOne({ status: 'confirmada' }));

      expect((await yaniDemo.get(`/api/users/${otherUser._id}`)).status).toBe(404);
      expect(
        (await yaniDemo.patch(`/api/users/${otherUser._id}/status`).send({ status: 'suspendido' })).status,
      ).toBe(404);
      expect((await inOther(() => User.findById(otherUser._id))).status).toBe('aprobado');
      expect((await yaniDemo.get(`/api/bookings/${otherRes._id}`)).status).toBe(404);
      expect((await yaniDemo.post(`/api/bookings/${otherRes._id}/cancel`)).status).toBe(404);
      expect((await inOther(() => Reservation.findById(otherRes._id))).status).toBe('confirmada');
      expect((await yaniDemo.patch(`/api/boxes/${otherBox._id}`).send({ name: 'Mío' })).status).toBe(404);

      const settings = (await lauraDemo.get('/api/settings')).body.settings;
      const book = await lauraDemo.post('/api/bookings').send({
        boxId: String(otherBox._id),
        dates: ['2026-12-22'],
        start: H(8),
        end: H(12),
        payType: 'total',
        acceptTerms: true,
        termsVersion: settings.termsVersion,
      });
      expect(book.status).toBe(404);
      expect(
        await runUnscoped(() => Reservation.countDocuments({ box: otherBox._id, date: '2026-12-22' })),
      ).toBe(0);
    });

    it('el mismo mail tiene una cuenta aparte en cada consultorio', async () => {
      // Cambia la contraseña en "almagro": en "demo" sigue valiendo la de antes.
      await request(ctx.app)
        .post('/api/auth/forgot')
        .set('X-Site-Host', ALMAGRO)
        .send({ email: 'laura@demo.com' });
      const mail = ctx.mailer.to('laura@demo.com').at(-1);
      const token = new URL(mail.text.match(/https?:\S+/)[0]).searchParams.get('token');
      // El enlace es de "almagro": en "demo" no sirve.
      const wrongSite = await request(ctx.app)
        .post('/api/auth/reset')
        .send({ token, password: 'otraClave123' });
      expect(wrongSite.status).toBe(400);
      const reset = await almagro(ctx.app).post('/api/auth/reset').send({ token, password: 'otraClave123' });
      expect(reset.status).toBe(200);

      const login = (app, host, password) => {
        const r = request(app).post('/api/auth/login');
        if (host) r.set('X-Site-Host', host);
        return r.send({ email: 'laura@demo.com', password });
      };
      expect((await login(ctx.app, ALMAGRO, 'otraClave123')).status).toBe(200);
      expect((await login(ctx.app, ALMAGRO, SEED_PASSWORD)).status).toBe(401);
      expect((await login(ctx.app, null, SEED_PASSWORD)).status).toBe(200);
      expect((await login(ctx.app, null, 'otraClave123')).status).toBe(401);
    });

    it('la sesión de un consultorio no vale en la dirección de otro', async () => {
      const laura = await loginAs(ctx.app, 'laura');
      expect((await laura.get('/api/auth/me')).status).toBe(200);
      const elsewhere = await laura.get('/api/auth/me').set('X-Site-Host', ALMAGRO);
      expect(elsewhere.status).toBe(401);
      expect((await laura.get('/api/auth/session').set('X-Site-Host', ALMAGRO)).body.user).toBeNull();
      expect((await laura.get('/api/bookings/mine').set('X-Site-Host', ALMAGRO)).status).toBe(401);
      // Y la administradora de uno no es administradora del otro.
      const yani = await loginAs(ctx.app, 'yanina');
      expect((await yani.get('/api/users').set('X-Site-Host', ALMAGRO)).status).toBe(401);
    });

    it('sin un consultorio en curso no se lee ni se escribe nada', async () => {
      setDefaultSite(null);
      try {
        await expect(User.find()).rejects.toThrow(/consultorio/);
        await expect(User.countDocuments()).rejects.toThrow(/consultorio/);
        await expect(Box.create({ name: 'Suelto' })).rejects.toThrow(/consultorio/);
        await expect(Box.insertMany([{ name: 'Suelto' }])).rejects.toThrow(/consultorio/);
        await expect(Reservation.aggregate([{ $match: {} }])).rejects.toThrow(/consultorio/);
        await expect(Settings.updateOne({ key: 'main' }, { $set: { pricePerHour: 1 } })).rejects.toThrow(
          /consultorio/,
        );
      } finally {
        setDefaultSite(DEFAULT_SITE);
      }
      // Y adentro de uno, un filtro con el consultorio de otro no alcanza para salirse.
      expect(await User.countDocuments({ site: OTHER._id })).toBe(5);
      expect(await User.findOne({ site: OTHER._id, email: 'laura@demo.com' })).toMatchObject({
        site: DEFAULT_SITE._id,
      });
    });
  });

  describe('altas y cambios de dirección', () => {
    it('no deja usar direcciones mal escritas, reservadas ni que sean o hayan sido de otro', async () => {
      const { sitesService } = ctx.services;
      for (const slug of ['', 'a', 'Con Espacios', 'ñandú', '-guion', 'guion-', 'www', 'api', 'a.b']) {
        await expect(sitesService.create({ slug, name: 'X' })).rejects.toMatchObject({ status: 400 });
      }
      await expect(sitesService.create({ slug: 'almagro', name: 'Otro' })).rejects.toMatchObject({
        status: 409,
      });
      await expect(sitesService.create({ slug: 'nuevo', name: '  ' })).rejects.toMatchObject({ status: 400 });
      const created = await sitesService.create({ slug: ' Nuevo-1 ', name: ' Consultorio Nuevo ' });
      expect(created).toMatchObject({ slug: 'nuevo-1', name: 'Consultorio Nuevo', active: true });
    });

    it('al cambiar la dirección, la vieja sigue entrando y la página sabe cuál es la vigente', async () => {
      const t = makeApp({ SITE_DOMAIN: 'entreturno.com.ar', DEFAULT_SITE: undefined });
      const { sitesService } = t.services;
      const renamed = await sitesService.rename(await sitesService.findBySlug('almagro'), 'puntoalmagro');
      expect(renamed).toMatchObject({ slug: 'puntoalmagro', oldSlugs: ['almagro'] });

      for (const host of ['almagro.entreturno.com.ar', 'puntoalmagro.entreturno.com.ar']) {
        const res = await request(t.app).get('/api/public/site').set('X-Site-Host', host);
        expect(res.body).toMatchObject({
          slug: 'puntoalmagro',
          url: 'https://puntoalmagro.entreturno.com.ar',
        });
      }
      // Los datos siguen siendo los mismos: se entra con la cuenta de siempre.
      const login = await request(t.app)
        .post('/api/auth/login')
        .set('X-Site-Host', 'almagro.entreturno.com.ar')
        .send({ email: 'laura@demo.com', password: SEED_PASSWORD });
      expect(login.status).toBe(200);
      // Nadie más puede quedarse con la dirección vieja.
      await expect(sitesService.create({ slug: 'almagro', name: 'Otro' })).rejects.toMatchObject({
        status: 409,
      });
      // Si por error dos consultorios tuvieran la misma dirección vieja, no se elige ninguno.
      await Site.collection.updateOne({ slug: 'demo' }, { $set: { oldSlugs: ['almagro'] } });
      sitesService.forget();
      const dup = await request(t.app)
        .get('/api/public/site')
        .set('X-Site-Host', 'almagro.entreturno.com.ar');
      expect(dup.status).toBe(404);
    });

    it('un consultorio dado de baja no abre', async () => {
      await Site.updateOne({ slug: 'almagro' }, { $set: { active: false } });
      ctx.services.sitesService.forget();
      expect((await request(ctx.app).get('/api/public/site').set('X-Site-Host', ALMAGRO)).status).toBe(404);
    });
  });

  describe('lo que corre solo', () => {
    it('las tareas automáticas pasan por todos los consultorios', async () => {
      const hold = (boxName) => async () => {
        const box = await Box.findOne({ name: boxName });
        const tenant = await User.findOne({ email: 'laura@demo.com' });
        return Reservation.create({
          tenant: tenant._id,
          box: box._id,
          date: '2026-12-15',
          start: H(8),
          end: H(12),
          payType: 'total',
          method: 'mp',
          total: 40000,
          paid: 0,
          status: 'pendiente_pago',
          holdUntil: new Date(FIXED_NOW.getTime() - 60 * 1000),
        });
      };
      const mine = await hold('Box 1')();
      const theirs = await inOther(hold('Box 2'));
      expect(await ctx.services.jobsService.expireHolds()).toBe(2);
      expect((await Reservation.findById(mine._id)).status).toBe('vencida');
      expect((await inOther(() => Reservation.findById(theirs._id))).status).toBe('vencida');
    });

    it('Mercado Pago vuelve por una sola dirección y cada cuenta queda en su consultorio', async () => {
      const yani = await loginAlmagro(ctx.app, 'yanina');
      const start = await yani.post('/api/payments/mp/account/connect');
      expect(start.status).toBe(200);
      const back = new URL(start.body.url);
      expect(back.pathname).toBe('/api/payments/mp/oauth/return');

      // La vuelta llega sin dirección de consultorio y sin sesión: solo manda a la página del consultorio.
      const ret = await request(ctx.app).get(back.pathname + back.search);
      expect(ret.status).toBe(302);
      const next = new URL(ret.headers.location);
      expect(next.pathname).toBe('/api/payments/mp/oauth/callback');
      expect(next.searchParams.get('state')).toBe(back.searchParams.get('state'));
      expect(await runUnscoped(() => MpAccount.countDocuments())).toBe(0);

      // Con ese mismo pedido, la administradora de OTRO consultorio no conecta nada.
      const yaniDemo = await loginAs(ctx.app, 'yanina');
      const stolen = await yaniDemo.get(next.pathname + next.search);
      expect(stolen.headers.location).toContain('mp=error');
      expect(await runUnscoped(() => MpAccount.countDocuments())).toBe(0);

      const again = await yani.post('/api/payments/mp/account/connect');
      const url2 = new URL(again.body.url);
      const ret2 = await request(ctx.app).get(url2.pathname + url2.search);
      const next2 = new URL(ret2.headers.location);
      const done = await yani.get(next2.pathname + next2.search);
      expect(done.headers.location).toBe('http://localhost:5173/admin/ajustes?mp=conectada');
      expect(await inOther(() => MpAccount.countDocuments())).toBe(1);
      expect(await MpAccount.countDocuments()).toBe(0);

      // Un pedido inventado o vencido no lleva a ningún lado.
      const invented = await request(ctx.app).get('/api/payments/mp/oauth/return?code=x&state=inventado');
      expect(invented.status).toBe(400);
    });

    it('las categorías de un consultorio no aparecen al pedir acceso en otro', async () => {
      await inOther(() => Category.create({ name: 'Coaches', pricePerHour: 25000, order: 9 }));
      const demo = (await request(ctx.app).get('/api/public/signup')).body.categories.map((c) => c.name);
      const other = (
        await request(ctx.app).get('/api/public/signup').set('X-Site-Host', ALMAGRO)
      ).body.categories.map((c) => c.name);
      expect(demo).not.toContain('Coaches');
      expect(other).toContain('Coaches');
    });
  });
});
