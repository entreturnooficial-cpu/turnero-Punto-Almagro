import { describe, it, expect } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Invoice, Reservation, Settings, User } from '../src/DAO/mongo/models/index.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { arcaQrUrl, creditNoteAsInvoice, renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';

const H = (h) => h * 60;
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };
const later = (minutes) => new Date(FIXED_NOW.getTime() + minutes * 60_000);

async function prepare(env = {}) {
  const arca = crearArcaSimulado({ puntosDeVenta: [3] });
  const ctx = makeApp(
    { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3', ...env },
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
  const book = (date, user = 'laura', start = 8) =>
    Reservation.create({
      tenant: users[user]._id,
      box: boxes[0]._id,
      date,
      start: H(start),
      end: H(start + 4),
      payType: 'total',
      method: 'mp',
      total: 40000,
      paid: 40000,
      status: 'confirmada',
      payments: [],
    });
  const cancel = (r) => Reservation.updateOne({ _id: r._id }, { status: 'cancelada' });
  const bill = async (range = OCTOBER) => (await yanina.post('/api/invoices/run').send(range)).body;
  const view = async (range = OCTOBER) => (await yanina.get('/api/invoices').query(range)).body;
  const annul = (id) => yanina.post(`/api/invoices/${id}/credit-note`);
  const notes = () => [...arca.comprobantes.values()].filter((c) => c.tipo === '13');
  return { ctx, arca, yanina, book, cancel, bill, view, annul, notes };
}

describe('facturar solo días terminados', () => {
  it('no factura el día de hoy, pero sí ayer', async () => {
    const t = await prepare();
    await t.book('2026-11-24');
    await t.book('2026-11-25', 'laura', 18); // hoy, a la tarde
    const today = { from: '2026-11-24', to: '2026-11-25' };
    for (const res of [
      await t.yanina.get('/api/invoices').query(today),
      await t.yanina.post('/api/invoices/run').send(today),
    ]) {
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/anterior a hoy/);
    }
    expect(await Invoice.countDocuments()).toBe(0);
    expect((await t.bill({ from: '2026-11-24', to: '2026-11-24' })).emitidas).not.toHaveLength(0);
    // A la medianoche de Buenos Aires ya se puede facturar el 25.
    t.ctx.setNow(new Date('2026-11-26T02:59:00Z'));
    expect((await t.yanina.get('/api/invoices').query(today)).status).toBe(400);
    t.ctx.setNow(new Date('2026-11-26T03:00:00Z'));
    expect((await t.yanina.get('/api/invoices').query(today)).status).toBe(200);
  });
});

describe('notas de crédito', () => {
  it('avisa del turno cancelado, anula la factura y deja facturar de nuevo lo que quedó', async () => {
    const t = await prepare();
    const first = await t.book('2026-10-05');
    await t.book('2026-10-12');
    const [{ id }] = (await t.bill()).emitidas;
    expect((await t.view()).creditNotesDue).toEqual([]);

    await t.cancel(first);
    // El aviso sale aunque se estén mirando otras fechas.
    for (const range of [OCTOBER, { from: '2026-09-01', to: '2026-09-30' }])
      expect((await t.view(range)).creditNotesDue).toEqual([
        expect.objectContaining({
          id,
          ...OCTOBER,
          number: 1,
          amount: 80000,
          count: 2,
          cancelled: 1,
          cancelledAmount: 40000,
          status: null,
        }),
      ]);
    const laura = await loginAs(t.ctx.app, 'laura');
    expect((await laura.post(`/api/invoices/${id}/credit-note`)).status).toBe(403);
    expect((await t.annul('mal')).status).toBe(404);
    expect((await t.yanina.get(`/api/invoices/${id}/credit-note/pdf`)).status).toBe(404);

    expect((await t.annul(id)).body).toMatchObject({ status: 'emitida', number: 1 });
    expect(t.notes()).toHaveLength(1);
    expect(t.notes()[0].datos).toMatchObject({ ImpTotal: '80000.00', CbteFch: '20261125' });
    expect(t.notes()[0].asociados).toMatch(
      /<Tipo>11<\/Tipo><PtoVta>3<\/PtoVta><Nro>1<\/Nro><Cuit>20123456786<\/Cuit>/,
    );
    const voided = await Invoice.findById(id);
    expect(voided).toMatchObject({
      status: 'anulada',
      number: 1,
      creditNote: { status: 'emitida', number: 1 },
    });
    expect(voided.creditNote.by).toBeTruthy();
    expect((await t.annul(id)).status).toBe(409); // no sale dos veces
    expect(t.notes()).toHaveLength(1);

    const view = await t.view();
    expect(view.creditNotesDue).toEqual([]);
    expect(view.voided).toEqual([expect.objectContaining({ id, number: 1, creditNoteNumber: 1 })]);
    expect(view.rows[0]).toMatchObject({ amount: 40000, invoice: null, billed: [] });
    for (const path of [`${id}/pdf`, `${id}/credit-note/pdf`, 'pdf?period=2026-10'])
      expect((await t.yanina.get(`/api/invoices/${path}`)).status).toBe(200);

    const [again] = (await t.bill()).emitidas;
    expect(again.number).toBe(2);
    expect((await Invoice.findById(again.id)).amount).toBe(40000);
  });

  it('anula una factura mal hecha sin turnos cancelados, y se vuelve a facturar corregida', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    await t.book('2026-10-12');
    const [{ id }] = (await t.bill()).emitidas;
    expect((await t.annul(id)).body).toMatchObject({ status: 'emitida', number: 1 });
    expect(t.notes()[0].datos).toMatchObject({ ImpTotal: '80000.00' });
    const view = await t.view();
    expect(view.creditNotesDue).toEqual([]);
    expect(view.voided).toEqual([expect.objectContaining({ id, creditNoteNumber: 1 })]);
    expect(view.rows[0]).toMatchObject({ amount: 80000, invoice: null, billed: [] });

    // Estaba mal la CUIT: se corrige y la factura nueva sale con la buena.
    await User.updateOne({ email: 'laura@demo.com' }, { cuit: '27123456780' });
    const [again] = (await t.bill()).emitidas;
    expect(again.number).toBe(2);
    const fresh = await Invoice.findById(again.id);
    expect(fresh.amount).toBe(80000);
    expect(String(fresh.comprobante.docNro)).toBe('27123456780');
    expect((await t.annul(id)).status).toBe(409); // la anulada no se anula dos veces
  });

  it('si esa nota queda en duda, la factura aparece para anular hasta confirmarla', async () => {
    const t = await prepare();
    await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    t.arca.fallar('FECAESolicitar', 'procesar-y-cortar');
    t.arca.fallar('FECompConsultar', 'cortar');
    expect((await t.annul(id)).body.status).toBe('incierta');
    expect((await t.view()).creditNotesDue).toEqual([
      expect.objectContaining({ id, status: 'incierta', count: 1, cancelled: 0, cancelledAmount: 0 }),
    ]);
    expect((await t.bill()).emitidas).toEqual([]); // mientras tanto sus turnos no se facturan de nuevo
    t.ctx.setNow(later(5));
    expect((await t.annul(id)).body).toMatchObject({ status: 'emitida', number: 1 });
    expect(t.notes()).toHaveLength(1);
    expect((await t.view()).creditNotesDue).toEqual([]);
  });

  it('muestra la factura aunque se haya cancelado su único turno', async () => {
    const t = await prepare();
    const only = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await t.cancel(only);
    const view = await t.view();
    expect(view.rows).toEqual([]);
    expect(view.creditNotesDue).toEqual([expect.objectContaining({ id, count: 1, cancelled: 1 })]);
  });

  it('si ARCA se corta, la confirma después sin hacer otra', async () => {
    const t = await prepare();
    const r = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await t.cancel(r);
    t.arca.fallar('FECAESolicitar', 'procesar-y-cortar');
    t.arca.fallar('FECompConsultar', 'cortar');
    expect((await t.annul(id)).body.status).toBe('incierta');
    expect((await Invoice.findById(id)).status).toBe('emitida');
    expect((await t.view()).creditNotesDue[0].status).toBe('incierta');
    expect((await t.annul(id)).body.status).toBe('incierta'); // todavía es pronto
    t.ctx.setNow(later(5));
    expect((await t.annul(id)).body).toMatchObject({ status: 'emitida', number: 1 });
    expect(t.notes()).toHaveLength(1);
    expect((await Invoice.findById(id)).status).toBe('anulada');
  });

  it('una nota en duda frena a las demás hasta confirmarla', async () => {
    const t = await prepare();
    const a = await t.book('2026-10-05');
    const b = await t.book('2026-10-06');
    const [{ id: idA }] = (await t.bill({ from: '2026-10-05', to: '2026-10-05' })).emitidas;
    const [{ id: idB }] = (await t.bill({ from: '2026-10-06', to: '2026-10-06' })).emitidas;
    await t.cancel(a);
    await t.cancel(b);
    t.arca.fallar('FECAESolicitar', 'procesar-y-cortar');
    t.arca.fallar('FECompConsultar', 'cortar');
    await t.annul(idA);
    expect((await t.annul(idB)).body).toMatchObject({ status: 'error', codigo: 'otra_en_duda' });
    expect(t.notes()).toHaveLength(1);
    t.ctx.setNow(later(5));
    expect((await t.annul(idB)).body).toMatchObject({ status: 'emitida', number: 2 });
    expect((await Invoice.findById(idA)).status).toBe('anulada');
    expect(t.notes()).toHaveLength(2);
  });

  it('si ARCA la rechaza, la factura sigue vigente y se puede reintentar', async () => {
    const t = await prepare();
    const r = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await t.cancel(r);
    t.arca.fallar('FECAESolicitar', 'rechazar', { codigo: 10015, mensaje: 'Dato mal' });
    expect((await t.annul(id)).body).toEqual({ status: 'rechazada', motivo: '10015: Dato mal' });
    expect((await t.view()).creditNotesDue[0]).toMatchObject({
      status: 'rechazada',
      notes: '10015: Dato mal',
    });
    expect((await t.annul(id)).body.status).toBe('emitida');
  });

  it('dos pedidos a la vez hacen una sola nota', async () => {
    const t = await prepare();
    const r = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await t.cancel(r);
    await Promise.all([t.annul(id), t.annul(id)]);
    expect(t.notes()).toHaveLength(1);
    expect((await Invoice.findById(id)).status).toBe('anulada');
  });

  it('en modo real le avisa a la profesional por mail', async () => {
    const t = await prepare({ ARCA_MODE: 'real' });
    const r = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await t.cancel(r);
    expect((await t.annul(id)).body.status).toBe('emitida');
    const mail = JSON.stringify(t.ctx.mailer.sent);
    expect(mail).toContain('Se anuló la factura del alquiler de octubre de 2026');
    expect(mail).toContain('Se canceló un turno que ya estaba facturado');

    // Sin turnos cancelados, el mail no habla de una cancelación.
    await t.book('2026-10-12');
    const [{ id: wrong }] = (await t.bill()).emitidas;
    t.ctx.mailer.sent.length = 0;
    expect((await t.annul(wrong)).body.status).toBe('emitida');
    const second = JSON.stringify(t.ctx.mailer.sent);
    expect(second).toContain('Hubo que corregir tu factura: se anuló la factura C');
    expect(second).not.toContain('Se canceló un turno');
    // No promete otra factura: puede que la haya anulado para sacar un turno cargado por error.
    expect(second).toContain('Si hay que volver a facturar esos turnos, te va a llegar una factura nueva.');
  });

  it('el PDF es una nota de crédito y dice qué factura anula', async () => {
    const t = await prepare();
    const r = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await t.cancel(r);
    await t.annul(id);
    const invoice = creditNoteAsInvoice(await Invoice.findById(id));
    const qr = JSON.parse(Buffer.from(arcaQrUrl(invoice).split('?p=')[1], 'base64').toString('utf8'));
    expect(qr).toMatchObject({ tipoCmp: 13, nroCmp: 1, importe: 40000 });
    const pdf = await renderInvoicesPdf([{ invoice, tenant: { name: 'Laura' }, billing: {} }], {
      compress: false,
    });
    const text = [...pdf.toString('latin1').matchAll(/<([0-9a-f]+)>/gi)]
      .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
      .join('');
    expect(text).toContain('COD. 013');
    expect(text).toContain('Anula la Factura C 00003-00000001 del 25/11/2026');
  });
});
