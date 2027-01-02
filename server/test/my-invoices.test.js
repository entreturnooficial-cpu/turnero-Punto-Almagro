import { inflateSync } from 'node:zlib';
import { describe, it, expect, vi } from 'vitest';
import PDFDocument from 'pdfkit';
import request from 'supertest';
import { makeApp, seed, loginAs } from './helpers.js';
import { EmailLog, Invoice, Reservation, Settings, User } from '../src/DAO/mongo/models/index.js';
import { crearArcaSimulado } from './support/arca-simulado.js';

const H = (h) => h * 60;
const SEPTEMBER = { from: '2026-09-01', to: '2026-09-30' };
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };
/** Para que supertest junte el archivo entero. */
const binary = (res, done) => {
  const parts = [];
  res.on('data', (chunk) => parts.push(chunk));
  res.on('end', () => done(null, Buffer.concat(parts)));
};
/** Lo que se lee en un PDF. */
const textOf = (pdf) =>
  [...pdf.toString('latin1').matchAll(/FlateDecode\n>>\nstream\n([\s\S]*?)\nendstream/g)]
    .flatMap(([, page]) => [
      ...inflateSync(Buffer.from(page, 'latin1'))
        .toString('latin1')
        .matchAll(/<([0-9a-f]+)>/gi),
    ])
    .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'))
    .join('');

async function prepare(mode = 'real') {
  const arca = crearArcaSimulado({ puntosDeVenta: [3] });
  const ctx = makeApp(
    { ARCA_MODE: mode, ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
    { arca: { fetchFn: arca.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') } },
  );
  const { users, boxes } = await seed();
  await Settings.updateOne(
    {},
    {
      $set: {
        'billing.businessName': 'Consultorio',
        'billing.address': 'Calle 123',
        'billing.cuit': '20123456786',
        'billing.pointOfSale': 3,
      },
    },
  );
  const yanina = await loginAs(ctx.app, 'yanina');
  const laura = await loginAs(ctx.app, 'laura');
  const book = (date, who = 'laura') =>
    Reservation.create({
      tenant: users[who]._id,
      box: boxes[0]._id,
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
  /** Le factura esas fechas y devuelve su identificador. */
  const bill = async (range, who = 'laura') => {
    const r = await yanina.post('/api/invoices/run').send({ ...range, tenant: String(users[who]._id) });
    return r.body.emitidas[0].id;
  };
  const annul = async (id) => (await yanina.post(`/api/invoices/${id}/credit-note`)).body;
  const mine = async (who = laura) => (await who.get('/api/invoices/mine')).body;
  return { ...ctx, arca, users, yanina, laura, book, bill, annul, mine };
}

describe('las facturas que ve la profesional', () => {
  it('las suyas, la más nueva primero, y solo con lo que hace falta para mostrarlas', async () => {
    const t = await prepare();
    await t.book('2026-09-07');
    await t.book('2026-10-05');
    await t.book('2026-10-06', 'martin');
    const first = await t.bill(SEPTEMBER);
    const wrong = await t.bill(OCTOBER);
    await t.bill(OCTOBER, 'martin');
    await t.annul(wrong);
    const again = await t.bill(OCTOBER);
    const common = { pointOfSale: 3, amount: 40000, date: '2026-11-25' };
    expect(await t.mine()).toEqual({
      test: false,
      invoices: [
        { id: again, ...OCTOBER, ...common, number: 4, status: 'emitida' },
        { id: wrong, ...OCTOBER, ...common, number: 2, status: 'anulada', creditNoteNumber: 1 },
        { id: first, ...SEPTEMBER, ...common, number: 1, status: 'emitida' },
      ],
    });
  });

  it('las que no salieron no se ven, ni su PDF', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    const id = await t.bill(OCTOBER);
    for (const status of ['pendiente', 'incierta', 'rechazada', 'revisar']) {
      await Invoice.updateOne({ _id: id }, { status });
      expect((await t.mine()).invoices, status).toEqual([]);
      expect((await t.laura.get(`/api/invoices/mine/${id}/pdf`)).status, status).toBe(404);
    }
  });

  it('con el servidor en modo prueba ve las de prueba, y dice que lo son; en modo real, solo las reales', async () => {
    const t = await prepare('prueba');
    await t.book('2026-10-05');
    const id = await t.bill(OCTOBER);
    expect(await t.mine()).toMatchObject({ test: true, invoices: [{ id, number: 1 }] });
    expect((await t.laura.get(`/api/invoices/mine/${id}/pdf`)).status).toBe(200);
    for (const ARCA_MODE of ['real', 'apagado']) {
      const other = makeApp({ ARCA_MODE });
      const laura = await loginAs(other.app, 'laura');
      expect(await t.mine(laura)).toEqual({ test: false, invoices: [] });
      expect((await laura.get(`/api/invoices/mine/${id}/pdf`)).status).toBe(404);
    }
  });

  it('baja el PDF de la suya y el de su nota de crédito; el de otra no existe para ella', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    await t.book('2026-10-06', 'martin');
    const hers = await t.bill(OCTOBER);
    const other = await t.bill(OCTOBER, 'martin');
    expect((await t.laura.get(`/api/invoices/mine/${hers}/credit-note/pdf`)).status).toBe(404); // sigue vigente
    await t.annul(hers);
    await t.annul(other);
    for (const [path, name] of [
      ['pdf', 'Factura - Laura Gomez - octubre de 2026.pdf'],
      ['credit-note/pdf', 'Nota de credito - Laura Gomez - octubre de 2026.pdf'],
    ]) {
      const pdf = await t.laura.get(`/api/invoices/mine/${hers}/${path}`).buffer().parse(binary);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
      expect(pdf.headers['content-disposition']).toContain(`filename="${name}"`);
      expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
      expect((await t.laura.get(`/api/invoices/mine/${other}/${path}`)).status).toBe(404);
      expect((await t.laura.get(`/api/invoices/mine/mal/${path}`)).status).toBe(404);
    }
  });

  it('también con la cuenta suspendida; sin sesión no, y la administradora tiene las suyas en Facturación', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    const id = await t.bill(OCTOBER);
    await User.updateOne({ _id: t.users.laura._id }, { status: 'suspendido' });
    expect((await t.mine()).invoices).toHaveLength(1);
    expect((await t.laura.get(`/api/invoices/mine/${id}/pdf`)).status).toBe(200);
    for (const path of ['mine', `mine/${id}/pdf`, `mine/${id}/credit-note/pdf`]) {
      expect((await request(t.app).get(`/api/invoices/${path}`)).status).toBe(401);
      expect((await t.yanina.get(`/api/invoices/${path}`)).status).toBe(403);
    }
    // Lo demás sigue siendo solo de la administradora.
    for (const path of ['', '?period=2026-10', `/${id}/pdf`, '/arca'])
      expect((await t.laura.get(`/api/invoices${path}`)).status).toBe(403);
  });

  it('en «Verla como profesional» no hay ninguna', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    const id = await t.bill(OCTOBER);
    const as = (path) => t.yanina.get(`/api/invoices/mine${path}`).set('X-Vista', 'profesional');
    expect((await as('')).body).toEqual({ test: false, invoices: [] });
    expect((await as(`/${id}/pdf`)).status).toBe(404);
  });
});

describe('el mail de la factura lleva el PDF', () => {
  const toLaura = (t) => t.mailer.to('laura@demo.com').at(-1);

  it('adjunto, con su nombre, y queda anotado en «Mails enviados»', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    await t.bill(OCTOBER);
    const mail = toLaura(t);
    const name = 'Factura - Laura Gómez - octubre de 2026.pdf';
    expect(mail.files).toEqual([{ name, content: expect.any(Buffer) }]);
    expect(mail.files[0].content.subarray(0, 4).toString()).toBe('%PDF');
    expect(textOf(mail.files[0].content)).toContain('Comp. Nro: 00000001');
    expect(mail.text).toMatch(
      /\n\nLa factura va adjunta en PDF, para guardarla o mandársela a tu contador\.$/,
    );
    expect(mail.look.button).toEqual({ label: 'Ver mis facturas', path: '/mis-reservas?ver=facturas' });
    expect((await EmailLog.findOne({ to: 'laura@demo.com' })).files).toEqual([name]);
    const { emails } = (await t.yanina.get('/api/notifications/emails')).body;
    expect(emails[0]).toMatchObject({ to: 'laura@demo.com', files: [name] });
  });

  it('al facturar se sabe si el mail salió; en modo prueba no hay ninguno', async () => {
    const t = await prepare();
    await t.book('2026-09-07');
    await t.book('2026-10-05');
    const run = async ({ yanina, users }, range) =>
      (await yanina.post('/api/invoices/run').send({ ...range, tenant: String(users.laura._id) })).body;
    expect((await run(t, SEPTEMBER)).emitidas).toEqual([expect.objectContaining({ mailed: true })]);
    t.mailer.send = async () => ({ provider: 'consola', ok: false, error: 'sin conexión' });
    expect((await run(t, OCTOBER)).emitidas).toEqual([expect.objectContaining({ mailed: false })]);

    const test = await prepare('prueba');
    await test.book('2026-10-05');
    const [issued] = (await run(test, OCTOBER)).emitidas;
    expect(issued).toMatchObject({ number: 1 });
    expect(issued).not.toHaveProperty('mailed');
  });

  it('el de la nota de crédito, con la nota', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    await t.annul(await t.bill(OCTOBER));
    const mail = toLaura(t);
    expect(mail.subject).toMatch(/^Se anuló la factura/);
    expect(mail.files.map((f) => f.name)).toEqual(['Nota de crédito - Laura Gómez - octubre de 2026.pdf']);
    expect(mail.text).toMatch(/\n\nLa nota de crédito va adjunta en PDF\.$/);
    expect(mail.look.button.path).toBe('/mis-reservas?ver=facturas');
    const note = textOf(mail.files[0].content);
    expect(note).toContain('NOTA DE CRÉDITO');
    expect(note).toContain('Anula la Factura C 00003-00000001');
    expect(note).toMatch(/CAE N°: \d{14}/);
    expect(note).toContain('Apellido y nombre: Laura Gómez');
  });

  it('si el PDF no se puede armar, el mail sale igual y no dice que va adjunto', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    const fail = () =>
      vi.spyOn(PDFDocument.prototype, 'addPage').mockImplementationOnce(() => {
        throw new Error('sin memoria');
      });
    fail();
    const id = await t.bill(OCTOBER);
    const [issued] = t.mailer.to('laura@demo.com');
    fail();
    expect((await t.annul(id)).status).toBe('emitida');
    vi.restoreAllMocks();
    const note = toLaura(t);
    for (const mail of [issued, note]) {
      expect(mail.files ?? []).toEqual([]);
      expect(mail.text).toContain('CAE: ');
      expect(mail.text).not.toMatch(/adjunt/);
      expect(mail.look.button.path).toBe('/mis-reservas?ver=facturas');
    }
    expect((await EmailLog.find({ to: 'laura@demo.com' })).map((m) => m.files ?? [])).toEqual([[], []]);
  });
});
