import fs from 'node:fs';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { makeApp, seed, loginAs, SEED_PASSWORD, FIXED_NOW, DEFAULT_SITE } from './helpers.js';
import {
  Site,
  User,
  Reservation,
  Invoice,
  Settings,
  MpAccount,
  TermsVersion,
} from '../src/DAO/mongo/models/index.js';
import { runInSite } from '../src/utils/site-context.util.js';
import { seedDatabase } from '../src/seed/seed-database.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { dumpDatabase, exportSiteData, EXPORT_FORMAT } from '../src/services/backup.service.js';
import { migrateToSites, siteModels } from '../src/services/site-migration.service.js';

/*
 * Varios consultorios en un solo sistema: lo que se sumó después de la separación por consultorio (facturas,
 * avisos a la dueña, la CUIT de cada uno, bajar los datos, la copia de cada noche) y el paso de la base de
 * Punto Almagro, que es de antes de que hubiera consultorios.
 */
const { EJSON } = mongoose.mongo.BSON;
const OTHER = {
  _id: new mongoose.Types.ObjectId('64b000000000000000000002'),
  slug: 'almagro',
  name: 'Punto Almagro',
  active: true,
};
const ALMAGRO = 'almagro.localhost:5173';
const H = (h) => h * 60;
const inOther = (fn) => runInSite(OTHER, fn);
const seedOther = () => inOther(() => seedDatabase({ password: SEED_PASSWORD, now: FIXED_NOW }));

/** Un navegador parado en la dirección de "almagro", ya adentro con esa cuenta. */
async function loginAlmagro(app, who) {
  const a = request.agent(app).set('X-Site-Host', ALMAGRO);
  const res = await a.post('/api/auth/login').send({ email: `${who}@demo.com`, password: SEED_PASSWORD });
  expect(res.status).toBe(200);
  return a;
}

/** Una reserva ya pagada de octubre (para facturar). */
const paidOctober = (tenant, box, date = '2026-10-05') =>
  Reservation.create({
    tenant,
    box,
    date,
    start: H(8),
    end: H(12),
    payType: 'total',
    method: 'mp',
    total: 40000,
    paid: 40000,
    status: 'confirmada',
    payments: [],
  });

/** Lo que ARCA pide que diga la factura, además de la CUIT. */
const FISCAL = { businessName: 'Consultorio', address: 'Calle 123, CABA' };

describe('varios consultorios en un solo sistema', () => {
  let demo;
  let other;
  beforeEach(async () => {
    await Site.create(OTHER);
    demo = await seed();
    other = await seedOther();
  });

  it('cada uno factura solo a sus profesionales y no ve ni baja las facturas del otro', async () => {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const ctx = makeApp(
      { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      { arca: { fetchFn: arcaSim.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') } },
    );
    await paidOctober(demo.users.laura._id, demo.boxes[0]._id);
    await inOther(() => paidOctober(other.users.laura._id, other.boxes[0]._id));
    await inOther(() => paidOctober(other.users.martin._id, other.boxes[1]._id, '2026-10-06'));
    const yaninaDemo = await loginAs(ctx.app, 'yanina');
    const yaninaOther = await loginAlmagro(ctx.app, 'yanina');

    const ids = (view) => view.rows.map((r) => r.tenant.id).sort();
    const demoView = (await yaninaDemo.get('/api/invoices?period=2026-10')).body;
    const otherView = (await yaninaOther.get('/api/invoices?period=2026-10')).body;
    expect(ids(demoView)).toEqual([String(demo.users.laura._id)]);
    expect(ids(otherView)).toEqual([String(other.users.laura._id), String(other.users.martin._id)].sort());

    // En el de ejemplo se factura; en el otro no aparece nada de eso.
    await yaninaDemo.patch('/api/settings').send({ billing: FISCAL });
    await yaninaOther.patch('/api/settings').send({ billing: FISCAL });
    const run = (await yaninaDemo.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(run.emitidas).toHaveLength(1);
    const inv = await Invoice.findOne();
    expect(String(inv.tenant)).toBe(String(demo.users.laura._id));
    expect(await inOther(() => Invoice.countDocuments())).toBe(0);
    expect((await yaninaOther.get(`/api/invoices/${inv.id}/pdf`)).status).toBe(404);
    expect((await yaninaOther.get('/api/invoices/pdf?period=2026-10')).status).toBe(404);
    const after = (await yaninaOther.get('/api/invoices?period=2026-10')).body;
    expect(after.rows.some((r) => r.invoice)).toBe(false);
    // Facturar en el otro no le factura a nadie del primero.
    await yaninaOther
      .post('/api/invoices/run')
      .send({ period: '2026-10', tenant: String(other.users.laura._id) });
    const theirs = await inOther(() => Invoice.find().lean());
    expect(theirs.map((i) => String(i.tenant))).toEqual([String(other.users.laura._id)]);
    expect(await Invoice.countDocuments()).toBe(1);
  });

  /** ARCA de mentira que tarda en contestar, así dos corridas de «Facturar» se superponen de verdad. */
  function slowArca(ms) {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const fetchFn = async (url, init) => {
      await new Promise((done) => setTimeout(done, ms));
      return arcaSim.fetchFn(url, init);
    };
    const firmar = () => Buffer.from('CMS-DE-PRUEBA').toString('base64');
    return { arcaSim, arca: { fetchFn, firmar } };
  }

  it('dos consultorios facturan a la vez: no se esperan, cada uno numera con su CUIT y comparten el pase de ARCA', async () => {
    const { arcaSim, arca } = slowArca(50);
    const ctx = makeApp({ ARCA_MODE: 'real' }, { arca });
    const yaninaDemo = await loginAs(ctx.app, 'yanina');
    const yaninaOther = await loginAlmagro(ctx.app, 'yanina');
    // Cada uno con su CUIT y, a propósito, el mismo número de punto de venta.
    const billing = (who, cuit) =>
      who.patch('/api/settings').send({ billing: { cuit, pointOfSale: 3, ...FISCAL } });
    expect((await billing(yaninaDemo, '20123456786')).status).toBe(200);
    expect((await billing(yaninaOther, '27123456780')).status).toBe(200);
    await paidOctober(demo.users.laura._id, demo.boxes[0]._id);
    await inOther(() => paidOctober(other.users.laura._id, other.boxes[0]._id));
    await inOther(() => paidOctober(other.users.martin._id, other.boxes[1]._id, '2026-10-06'));

    const [mine, theirs] = (
      await Promise.all([
        yaninaDemo.post('/api/invoices/run').send({ period: '2026-10' }),
        yaninaOther.post('/api/invoices/run').send({ period: '2026-10' }),
      ])
    ).map((res) => res.body);
    expect(mine.error).toBeUndefined();
    expect(theirs.error).toBeUndefined();
    expect(mine.emitidas.map((e) => e.number)).toEqual([1]);
    expect(theirs.emitidas.map((e) => e.number).sort()).toEqual([1, 2]);
    const numbers = (list) => list.map((i) => `${i.emitterCuit} PV ${i.pointOfSale} N.º ${i.number}`).sort();
    expect(numbers(await Invoice.find().lean())).toEqual(['20123456786 PV 3 N.º 1']);
    expect(numbers(await inOther(() => Invoice.find().lean()))).toEqual([
      '27123456780 PV 3 N.º 1',
      '27123456780 PV 3 N.º 2',
    ]);
    // Un solo pase de ARCA para los dos (el certificado es el mismo) y tres facturas pedidas.
    expect(arcaSim.cuantos('loginCms')).toBe(1);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(3);
  });

  it('en el mismo consultorio, dos «Facturar» a la vez no repiten número: el segundo espera su turno', async () => {
    const { arcaSim, arca } = slowArca(100);
    const ctx = makeApp({ ARCA_MODE: 'real' }, { arca });
    const yanina = await loginAlmagro(ctx.app, 'yanina');
    const settings = await yanina
      .patch('/api/settings')
      .send({ billing: { cuit: '27123456780', pointOfSale: 3, ...FISCAL } });
    expect(settings.status).toBe(200);
    await inOther(() => paidOctober(other.users.laura._id, other.boxes[0]._id));
    await inOther(() => paidOctober(other.users.martin._id, other.boxes[1]._id, '2026-10-06'));

    const run = (tenant) =>
      yanina.post('/api/invoices/run').send({ period: '2026-10', ...(tenant && { tenant: String(tenant) }) });
    const results = (await Promise.all([run(other.users.laura._id), run(other.users.martin._id)])).map(
      (res) => res.body,
    );
    const busy = results.filter((r) => r.error);
    expect(busy).toHaveLength(1);
    expect(busy[0].error).toEqual({
      codigo: 'ocupado',
      mensaje: expect.stringMatching(/^Ya se está facturando/),
    });
    expect(results.flatMap((r) => r.emitidas).map((e) => e.number)).toEqual([1]);
    // Al volver a tocar «Facturar», la que quedó sale con el número siguiente.
    const again = (await run()).body;
    expect(again.error).toBeUndefined();
    expect(again.emitidas.map((e) => e.number)).toEqual([2]);
    const issued = await inOther(() => Invoice.find({ status: 'emitida' }).lean());
    expect(issued.map((i) => i.number).sort()).toEqual([1, 2]);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(2);
  });

  it('los avisos de la administración le llegan a la dueña de ese consultorio y no a la del otro', async () => {
    const ctx = makeApp();
    await inOther(() => User.updateOne({ email: 'yanina@demo.com' }, { email: 'duena@almagro.com' }));
    await inOther(() =>
      User.create({
        role: 'admin',
        support: true,
        status: 'aprobado',
        name: 'Soporte Entreturno',
        email: 'soporte@entreturno.com',
        emailVerified: true,
        passwordHash: 'x',
      }),
    );
    await ctx.services.notifier.notifyAdmins('Nueva solicitud de acceso: Paula', 'texto');
    await inOther(() => ctx.services.notifier.notifyAdmins('Cancelación: Laura', 'texto'));
    expect(ctx.mailer.to('yanina@demo.com').map((m) => m.subject)).toEqual([
      'Nueva solicitud de acceso: Paula',
    ]);
    expect(ctx.mailer.to('duena@almagro.com').map((m) => m.subject)).toEqual(['Cancelación: Laura']);
    expect(ctx.mailer.to('soporte@entreturno.com')).toHaveLength(0);
    // El nombre que se ve en el mail es el del consultorio de cada aviso.
    expect(ctx.mailer.to('duena@almagro.com')[0].fromName).toBe('Punto Almagro');
    expect(ctx.mailer.to('yanina@demo.com')[0].fromName).toBe(DEFAULT_SITE.name);
  });

  it('una CUIT no puede facturar en dos consultorios', async () => {
    const ctx = makeApp();
    const yaninaDemo = await loginAs(ctx.app, 'yanina');
    const yaninaOther = await loginAlmagro(ctx.app, 'yanina');
    const cuit = '20123456786';
    expect((await yaninaDemo.patch('/api/settings').send({ billing: { cuit } })).status).toBe(200);
    const taken = await yaninaOther.patch('/api/settings').send({ billing: { cuit } });
    expect(taken.status).toBe(409);
    expect(taken.body.error.message).toMatch(/otro consultorio/);
    expect((await inOther(() => Settings.findOne().lean())).billing?.cuit ?? '').toBe('');
    // En el suyo se puede volver a guardar, y otra CUIT en el otro, también.
    expect((await yaninaDemo.patch('/api/settings').send({ billing: { cuit } })).status).toBe(200);
    expect((await yaninaOther.patch('/api/settings').send({ billing: { cuit: '27123456780' } })).status).toBe(
      200,
    );
  });

  it('cada consultorio baja solo sus datos, sin contraseñas, enlaces para entrar ni pases de Mercado Pago', async () => {
    const ctx = makeApp();
    await inOther(() =>
      MpAccount.create({ key: 'main', status: 'conectada', accessToken: 'pase-secreto-mp' }),
    );
    // Un mail simulado (en la compu el registro guarda el enlace completo): el archivo igual lo tapa.
    await inOther(() => ctx.services.authService.forgotPassword({ email: 'laura@demo.com' }));
    const [resetMail] = ctx.mailer.to('laura@demo.com');
    const token = resetMail.text.match(/restablecer\?token=([\w-]+)/)[1];
    const yaninaOther = await loginAlmagro(ctx.app, 'yanina');
    const res = await yaninaOther.get('/api/settings/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('datos-almagro-2026-11-25.json');
    const data = JSON.parse(res.text);
    expect(data.format).toBe(EXPORT_FORMAT);
    expect(data.site).toMatchObject({ slug: 'almagro', name: 'Punto Almagro' });
    for (const docs of Object.values(data.collections)) {
      for (const doc of docs) expect(doc.site).toBe(String(OTHER._id));
    }
    expect(data.collections.users).toHaveLength(await inOther(() => User.countDocuments()));
    expect(data.collections.reservations).toHaveLength(await inOther(() => Reservation.countDocuments()));
    expect(data.collections.reservations.length).toBeGreaterThan(0);
    expect(data.collections.mpaccounts).toBeUndefined();
    expect(res.text).not.toMatch(/passwordHash|tokenVersion|resetTokenHash|pase-secreto-mp/);
    expect(res.text).not.toContain(token);
    expect(data.collections.emaillogs.some((m) => m.body.includes('restablecer?token=(oculto)'))).toBe(true);
    expect(data.what.users).toMatch(/cuentas/);
    // Una profesional no puede bajarlos.
    expect((await (await loginAlmagro(ctx.app, 'laura')).get('/api/settings/export')).status).toBe(403);
    // Lo mismo, sin la página: es lo que se le entrega a una clienta que se va.
    const direct = await exportSiteData(OTHER, FIXED_NOW);
    expect(direct.collections.users.map((u) => u.email).sort()).toEqual(
      data.collections.users.map((u) => u.email).sort(),
    );
  });

  it('si el mail salió de verdad, la administración no ve el enlace para elegir la contraseña de otra persona', async () => {
    const ctx = makeApp();
    ctx.mailer.send = async (mail) => {
      ctx.mailer.sent.push(mail);
      return { provider: 'resend', ok: true };
    };
    const forgot = await request(ctx.app).post('/api/auth/forgot').send({ email: 'laura@demo.com' });
    expect(forgot.status).toBeLessThan(300);
    // A Laura le llega el enlace completo...
    const [sent] = ctx.mailer.to('laura@demo.com');
    const token = sent.text.match(/restablecer\?token=([\w-]+)/)[1];
    // ...pero en la lista de mails enviados que ve la administración, tapado.
    const yanina = await loginAs(ctx.app, 'yanina');
    const { emails } = (await yanina.get('/api/notifications/emails')).body;
    const logged = emails.find((m) => m.to === 'laura@demo.com');
    expect(logged.body).toContain('restablecer?token=(oculto)');
    expect(JSON.stringify(emails)).not.toContain(token);
    // Y el enlace que recibió Laura sigue sirviendo.
    const reset = await request(ctx.app).post('/api/auth/reset').send({ token, password: 'otra-clave-123' });
    expect(reset.status).toBeLessThan(300);
  });

  it('la copia de cada noche lleva a todos los consultorios', async () => {
    const { collections } = EJSON.parse(await dumpDatabase(), { relaxed: false });
    const sitesIn = (docs) => [...new Set(docs.map((d) => String(d.site)))].sort();
    const both = [String(DEFAULT_SITE._id), String(OTHER._id)].sort();
    expect(collections.sites.map((s) => s.slug).sort()).toEqual(['almagro', 'demo']);
    expect(sitesIn(collections.users)).toEqual(both);
    expect(sitesIn(collections.reservations)).toEqual(both);
  });
});

describe('paso de la base de Punto Almagro (un consultorio) a la de varios', () => {
  const PA = JSON.parse(fs.readFileSync(new URL('../sites/puntoalmagro.json', import.meta.url), 'utf8'));

  /** Deja la base como estaba antes de los consultorios: sin el campo site, sin consultorios e índices viejos. */
  async function oldDatabase() {
    await seed();
    await MpAccount.create({ key: 'main', status: 'conectada', accessToken: 'x' });
    for (const m of siteModels()) {
      await m.collection.updateMany({}, { $unset: { site: '' } });
      for (const idx of await m.collection.indexes().catch(() => [])) {
        if (idx.name !== '_id_' && 'site' in idx.key) await m.collection.dropIndex(idx.name);
      }
    }
    await Site.collection.deleteMany({});
    await User.collection.createIndex({ email: 1 }, { unique: true });
    await Settings.collection.createIndex({ key: 1 }, { unique: true });
    await MpAccount.collection.createIndex({ key: 1 }, { unique: true });
    await TermsVersion.collection.createIndex({ version: 1 }, { unique: true });
  }

  const countAll = async () =>
    Object.fromEntries(
      await Promise.all(siteModels().map(async (m) => [m.modelName, await m.collection.countDocuments()])),
    );

  // La base de pruebas la comparten todos los archivos: se deja con los índices de ahora (sin los viejos que se
  // armaron acá), para no cambiarles nada a las pruebas que vienen después.
  afterEach(async () => {
    for (const m of siteModels()) await m.syncIndexes();
  });

  it('todo pasa a Punto Almagro sin perder nada, la página anda y se puede correr de nuevo', async () => {
    const ctx = makeApp({ DEFAULT_SITE: 'puntoalmagro' });
    await oldDatabase();
    const before = await countAll();
    expect(before.User).toBeGreaterThan(3);
    expect(before.Reservation).toBeGreaterThan(3);

    const r = await migrateToSites({ sitesService: ctx.services.sitesService, site: PA });
    expect(r.created).toBe(true);
    expect(r.site).toMatchObject({
      slug: 'puntoalmagro',
      name: 'Punto Almagro',
      brand: '/marcas/puntoalmagro',
    });
    expect(r.before).toEqual(before);
    expect(await countAll()).toEqual(before);
    expect(r.dropped.sort()).toEqual(
      ['mpaccounts.key_1', 'settings.key_1', 'termsversions.version_1', 'users.email_1'].sort(),
    );
    for (const m of siteModels()) {
      expect(await m.collection.countDocuments({ site: { $ne: r.site._id } })).toBe(0);
    }

    // La página de antes sigue andando, ahora como Punto Almagro.
    const site = (await request(ctx.app).get('/api/public/site')).body;
    expect(site).toMatchObject({ slug: 'puntoalmagro', subtitle: 'Consultorios y gabinetes' });
    const yanina = await loginAs(ctx.app, 'yanina');
    expect((await yanina.get('/api/auth/me')).body.user.email).toBe('yanina@demo.com');
    expect((await yanina.get('/api/boxes')).body.boxes).toHaveLength(3);
    const laura = await loginAs(ctx.app, 'laura');
    expect((await laura.get('/api/bookings/mine')).status).toBe(200);

    // Ahora el mismo mail puede tener cuenta en otro consultorio (antes, un mail era una cuenta en toda la base).
    await Site.create(OTHER);
    await inOther(() =>
      User.create({ role: 'tenant', name: 'Yanina en otro', email: 'yanina@demo.com', passwordHash: 'x' }),
    );

    // Otra vez: no cambia nada (y como ya hay otro consultorio, tampoco se queja: el suyo ya existe).
    const again = await migrateToSites({ sitesService: ctx.services.sitesService, site: PA, force: true });
    expect(again).toMatchObject({ created: false, marked: {}, dropped: [] });
  });

  it('si ya hay otros consultorios, no toca nada', async () => {
    const ctx = makeApp();
    await oldDatabase();
    await Site.create(OTHER);
    await expect(migrateToSites({ sitesService: ctx.services.sitesService, site: PA })).rejects.toThrow(
      /otros consultorios/,
    );
    expect(await User.collection.countDocuments({ site: { $exists: true } })).toBe(0);
    expect(await Site.countDocuments({ slug: 'puntoalmagro' })).toBe(0);
  });

  it('el logo de cada consultorio está en su carpeta y tiene los cuatro archivos', () => {
    const dir = new URL(`../../client/public${PA.brand}/`, import.meta.url);
    for (const f of ['logo.png', 'isotipo.png', 'favicon.png', 'apple-touch-icon.png']) {
      expect(fs.existsSync(new URL(f, dir)), f).toBe(true);
    }
  });
});
