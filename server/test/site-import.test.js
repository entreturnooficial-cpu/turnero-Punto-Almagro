import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed } from './helpers.js';
import { Site, User, Box, Category, Machine, Settings, TermsVersion } from '../src/DAO/mongo/models/index.js';
import { createSiteImportService, privacyTextFor } from '../src/services/site-import.service.js';
import { runInSite, runUnscoped } from '../src/utils/site-context.util.js';

/** Un consultorio inventado, con las reglas que pidió el primero de verdad. */
const file = () => ({
  site: {
    slug: 'Villa-Crespo',
    oldSlugs: ['espacio-vc'],
    name: 'Espacio Villa Crespo',
    tagline: 'Consultorios por turno',
    accreditation: '  Habilitado por el Gobierno de la Ciudad  ',
  },
  admins: [{ name: 'Soporte', email: 'Soporte@Ejemplo.com' }],
  settings: {
    pricePerHour: 25000,
    slotHours: 4,
    openMin: 480,
    closeMin: 1200,
    openDays: [1, 2, 3, 4, 5, 6],
    depositPct: 50,
    payWindowMin: 15,
    maxBalances: 0,
    cancelDays: 7,
    lateRefundPct: 0,
    depositNonRefundable: true,
    rescheduleMax: 1,
    rescheduleDaysBefore: 3,
    bookingWeeksAhead: 4,
    terms: 'La seña no es reembolsable.\nHasta terminar de pagar un turno señado, no se puede reservar otro.',
    billing: { cuit: '20123456786', businessName: 'Ana Pérez', address: 'Calle 123, CABA', pointOfSale: 1 },
  },
  privacy: { responsible: 'Ana Pérez', address: 'Calle 123, CABA', email: 'ana@ejemplo.com' },
  categories: [
    { name: 'Médicos', pricePerHour: 25000 },
    { name: 'Esteticistas', note: 'Sin práctica médica.', pricePerHour: 15000 },
  ],
  boxes: [{ name: 'Consultorio 1', desc: 'Con escritorio.' }, { name: 'Gabinete' }],
  machines: [{ name: 'Radiofrecuencia', pricePerHour: 3000 }],
});

describe('alta de un consultorio desde un archivo', () => {
  let ctx;
  let importer;
  beforeEach(async () => {
    ctx = makeApp();
    await seed();
    importer = createSiteImportService(ctx.services);
  });

  it('crea el consultorio con su dirección, sus ajustes y sus cosas, sin tocar a los demás', async () => {
    const before = { users: await User.countDocuments(), boxes: await Box.countDocuments() };
    const done = await importer.run(file());
    expect(done).toMatchObject({ categories: 2, boxes: 2, machines: 1, admins: ['soporte@ejemplo.com'] });

    const site = await Site.findOne({ slug: 'villa-crespo' }).lean();
    expect(site).toMatchObject({
      name: 'Espacio Villa Crespo',
      accreditation: 'Habilitado por el Gobierno de la Ciudad',
      oldSlugs: ['espacio-vc'],
      active: true,
    });
    await runInSite(site, async () => {
      const s = await Settings.findOne();
      expect(s).toMatchObject({
        pricePerHour: 25000,
        maxBalances: 0,
        depositNonRefundable: true,
        lateRefundPct: 0,
        rescheduleMax: 1,
        rescheduleDaysBefore: 3,
        bookingWeeksAhead: 4,
        termsVersion: 1,
        privacyVersion: 1,
      });
      expect(s.toObject()).not.toHaveProperty('cbu');
      expect(s.billing).toMatchObject({ cuit: '20123456786', businessName: 'Ana Pérez', pointOfSale: 1 });
      expect(s.privacyText.split('\n')[0]).toBe(
        'Responsable de la base de datos: Ana Pérez, con domicilio en Calle 123, CABA y mail ana@ejemplo.com.',
      );
      expect(s.privacyText).toBe(privacyTextFor(file().privacy));
      expect(await TermsVersion.findOne({ version: 1 })).toMatchObject({ text: s.terms });
      expect((await Category.find().sort({ order: 1 })).map((c) => `${c.name} ${c.pricePerHour}`)).toEqual([
        'Médicos 25000',
        'Esteticistas 15000',
      ]);
      expect((await Box.find().sort({ order: 1 })).map((b) => b.name)).toEqual(['Consultorio 1', 'Gabinete']);
      expect(await Machine.countDocuments()).toBe(1);
      expect(await User.find()).toMatchObject([{ role: 'admin', status: 'aprobado', emailVerified: true }]);
    });
    // El consultorio de siempre quedó igual.
    expect({ users: await User.countDocuments(), boxes: await Box.countDocuments() }).toEqual(before);
    expect(await runUnscoped(() => Settings.countDocuments())).toBe(2);
  });

  it('la administradora elige su contraseña con el mail y entra por la dirección del consultorio', async () => {
    await importer.run(file());
    const [mail] = ctx.mailer.to('soporte@ejemplo.com');
    expect(mail.subject).toBe('Restablecé tu contraseña');
    expect(mail.fromName).toBe('Espacio Villa Crespo');
    const token = new URL(mail.text.match(/https?:\S+/)[0]).searchParams.get('token');
    const host = 'villa-crespo.localhost';
    const reset = await request(ctx.app)
      .post('/api/auth/reset')
      .set('X-Site-Host', host)
      .send({ token, password: 'unaClaveNueva1' });
    expect(reset.status).toBe(200);
    expect(reset.body.user).toMatchObject({ role: 'admin', email: 'soporte@ejemplo.com' });
    // Por la dirección vieja también entra, y la página sabe cuál es la vigente.
    const old = await request(ctx.app).get('/api/public/site').set('X-Site-Host', 'espacio-vc.localhost');
    expect(old.body).toMatchObject({ slug: 'villa-crespo', name: 'Espacio Villa Crespo' });
    // En el otro consultorio esa cuenta no existe.
    const elsewhere = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: 'soporte@ejemplo.com', password: 'unaClaveNueva1' });
    expect(elsewhere.status).toBe(401);
  });

  it('con --sin-mail no manda nada, y con una contraseña de prueba se entra con esa', async () => {
    await importer.run(file(), { send: false, password: 'claveDePrueba1' });
    expect(ctx.mailer.sent).toHaveLength(0);
    const login = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Site-Host', 'villa-crespo.localhost')
      .send({ email: 'soporte@ejemplo.com', password: 'claveDePrueba1' });
    expect(login.status).toBe(200);
  });

  it('si el archivo está mal o el consultorio ya existe, no escribe nada', async () => {
    const sites = () => Site.countDocuments();
    const start = await sites();
    const bad = [
      { ...file(), categories: [] },
      { ...file(), boxes: [] },
      { ...file(), admins: [] },
      { ...file(), admins: [{ name: 'A', email: 'no-es-un-mail' }] },
      { ...file(), settings: { ...file().settings, openMin: 485 } },
      { ...file(), settings: { ...file().settings, billing: { cuit: '20123456780' } } },
      { ...file(), settings: { ...file().settings, precioInventado: 1 } },
      { ...file(), settings: { ...file().settings, cbu: '0000003100099887766554' } }, // ya no hay CBU
      { ...file(), site: { ...file().site, slug: 'www' } },
      { ...file(), site: { ...file().site, oldSlugs: ['demo'] } },
      { ...file(), otraCosa: true },
    ];
    for (const input of bad) {
      await expect(importer.run(input)).rejects.toMatchObject({ status: expect.any(Number) });
      expect(await sites()).toBe(start);
    }
    await importer.run(file());
    await expect(importer.run(file())).rejects.toMatchObject({ status: 409 });
    expect(await sites()).toBe(start + 1);
    expect(await runUnscoped(() => User.countDocuments({ email: 'soporte@ejemplo.com' }))).toBe(1);
  });

  it('si la CUIT ya factura en otro consultorio, no da de alta nada', async () => {
    await importer.run(file());
    const start = await Site.countDocuments();
    const same = { ...file(), site: { ...file().site, slug: 'palermo', oldSlugs: [] } };
    await expect(importer.run(same)).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/otro consultorio/),
    });
    expect(await Site.countDocuments()).toBe(start);
    expect(await Site.exists({ slug: 'palermo' })).toBeNull();
  });
});
