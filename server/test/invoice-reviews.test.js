import { describe, it, expect } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Invoice, Reservation, Settings, User } from '../src/DAO/mongo/models/index.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';

const H = (h) => h * 60;
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };
const later = (minutes) => new Date(FIXED_NOW.getTime() + minutes * 60_000);

async function prepare() {
  const arca = crearArcaSimulado({ puntosDeVenta: [3] });
  const ctx = makeApp(
    { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
    { arca: { fetchFn: arca.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') } },
  );
  const { users, boxes } = await seed();
  await Settings.updateOne(
    {},
    { $set: { 'billing.businessName': 'Consultorio', 'billing.address': 'Calle 123' } },
  );
  const yanina = await loginAs(ctx.app, 'yanina');
  const book = (date, over = {}) =>
    Reservation.create({
      tenant: users.laura._id,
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
      ...over,
    });
  const bill = async () => (await yanina.post('/api/invoices/run').send(OCTOBER)).body;
  const view = async (range = OCTOBER) => (await yanina.get('/api/invoices').query(range)).body;
  const review = (id) => yanina.get(`/api/invoices/${id}/review`);
  const resolve = (id, action) => yanina.post(`/api/invoices/${id}/review`).send({ action });
  /** ARCA procesa el pedido, la respuesta se pierde y tampoco contesta la consulta: queda en duda. */
  const cut = () => {
    arca.fallar('FECAESolicitar', 'procesar-y-cortar');
    arca.fallar('FECompConsultar', 'cortar');
  };
  /** Lo que tiene ARCA con ese número pasa a ser otra cosa. */
  const change = (type, number, data) =>
    Object.assign(arca.comprobantes.get(`20123456786:3:${type}:${number}`).datos, data);
  /** Una factura que quedó para revisar. */
  const stuck = async (data) => {
    await book('2026-10-05');
    cut();
    await bill();
    change(11, 1, data);
    ctx.setNow(later(5));
    expect((await bill()).revisar).toHaveLength(1);
    return Invoice.findOne();
  };
  return { ctx, arca, users, yanina, book, bill, view, review, resolve, cut, change, stuck };
}

describe('facturas para revisar', () => {
  it('si ARCA tiene otro comprobante con ese número, se libera y se factura de nuevo', async () => {
    const t = await prepare();
    const { id } = await t.stuck({ ImpTotal: '999.00', DocNro: '27123456780' });
    // Se ve aunque se estén mirando otras fechas.
    expect((await t.view({ from: '2026-09-01', to: '2026-09-30' })).reviews).toEqual([
      expect.objectContaining({ id, kind: 'factura', number: 1, amount: 40000, ...OCTOBER }),
    ]);
    expect((await t.review(id)).body).toMatchObject({
      status: 'ok',
      action: 'liberar',
      ours: { total: 40000 },
      arca: { total: 999, docNro: '27123456780' },
    });
    // No se puede vincular lo que no es nuestro.
    expect((await t.resolve(id, 'vincular')).status).toBe(409);
    expect((await Invoice.findById(id)).status).toBe('revisar');

    expect((await t.resolve(id, 'liberar')).body).toEqual({ status: 'ok', action: 'liberar' });
    const freed = await Invoice.findById(id);
    expect(freed.status).toBe('rechazada');
    expect(freed.review).toMatchObject({ action: 'liberar' });
    expect(freed.review.by).toBeTruthy();
    expect((await t.view()).reviews).toEqual([]);
    expect((await t.bill()).emitidas).toEqual([expect.objectContaining({ number: 2 })]);
    expect((await t.review(id)).status).toBe(409); // ya no está para revisar
  });

  it('si es la misma factura con otra fecha, se vincula con los datos de ARCA y no se puede liberar', async () => {
    const t = await prepare();
    const { id } = await t.stuck({ CbteFch: '20261124' });
    expect((await t.review(id)).body.action).toBe('vincular');
    expect((await t.resolve(id, 'liberar')).status).toBe(409);
    expect((await t.resolve(id, 'vincular')).body.status).toBe('ok');
    const linked = await Invoice.findById(id);
    expect(linked).toMatchObject({ status: 'emitida', number: 1, comprobante: { fecha: '2026-11-24' } });
    expect(linked.cae).toMatch(/^\d{14}$/);
    expect((await t.bill()).emitidas).toHaveLength(0);
    expect(t.arca.comprobantes.size).toBe(1);
  });

  it('si ARCA no contesta no cambia nada, y solo entra la administradora', async () => {
    const t = await prepare();
    const { id } = await t.stuck({ ImpTotal: '999.00' });
    t.arca.fallar('FECompConsultar', 'cortar');
    expect((await t.review(id)).body.status).toBe('error');
    t.arca.fallar('FECompConsultar', 'cortar');
    expect((await t.resolve(id, 'liberar')).body.status).toBe('error');
    expect((await Invoice.findById(id)).status).toBe('revisar');
    const laura = await loginAs(t.ctx.app, 'laura');
    expect((await laura.get(`/api/invoices/${id}/review`)).status).toBe(403);
    expect((await laura.post(`/api/invoices/${id}/review`).send({ action: 'liberar' })).status).toBe(403);
    expect((await t.resolve(id, 'borrar')).status).toBe(400);
    expect((await t.review('mal')).status).toBe(404);
  });

  it.each([
    ['liberar', { ImpTotal: '1.00' }, 'emitida'],
    ['vincular', { CbteFch: '20261124' }, 'anulada'],
  ])('una nota de crédito para revisar: %s', async (action, data, status) => {
    const t = await prepare();
    const r = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await Reservation.updateOne({ _id: r._id }, { status: 'cancelada' });
    const annul = async () => (await t.yanina.post(`/api/invoices/${id}/credit-note`)).body;
    t.cut();
    await annul();
    t.change(13, 1, data);
    t.ctx.setNow(later(5));
    expect((await annul()).status).toBe('revisar');
    expect((await t.view()).reviews).toEqual([expect.objectContaining({ id, kind: 'nota', number: 1 })]);
    expect((await t.review(id)).body.action).toBe(action);
    expect((await t.resolve(id, action)).body.status).toBe('ok');
    expect((await Invoice.findById(id)).status).toBe(status);
    if (action === 'liberar') expect(await annul()).toMatchObject({ status: 'emitida', number: 2 });
  });
});

describe('la factura no cambia después', () => {
  it('el PDF sale con los datos del día que se facturó', async () => {
    const t = await prepare();
    await User.updateOne({ _id: t.users.laura._id }, { address: 'Calle Vieja 1' });
    await t.book('2026-10-05');
    await t.bill();
    await User.updateOne({ _id: t.users.laura._id }, { address: 'Calle Nueva 2', name: 'Otro Nombre' });
    const invoice = await Invoice.findOne().populate('tenant');
    const text = async (doc) =>
      [
        ...(
          await renderInvoicesPdf(
            [{ invoice: doc, tenant: invoice.tenant, billing: { businessName: 'Nuevo', address: 'Otra 9' } }],
            { compress: false },
          )
        )
          .toString('latin1')
          .matchAll(/<([0-9a-f]+)>/gi),
      ]
        .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
        .join('');
    const frozen = await text(invoice);
    for (const s of ['Calle Vieja 1', 'Laura Gómez', 'Consultorio', 'Calle 123']) expect(frozen).toContain(s);
    for (const s of ['Calle Nueva 2', 'Otro Nombre', 'Otra 9']) expect(frozen).not.toContain(s);
    // Las de antes no tienen esos datos guardados: siguen saliendo con los de hoy.
    invoice.printed = undefined;
    expect(await text(invoice)).toContain('Calle Nueva 2');
  });
});

describe('plata que quedó por cancelaciones', () => {
  it('muestra lo retenido por la fecha en que se canceló, sin lo devuelto ni lo que sigue facturado', async () => {
    const t = await prepare();
    const cancelled = (at, refund, over) => ({
      status: 'cancelada',
      cancel: { at: new Date(at), by: 'tenant', refund, refunded: true },
      ...over,
    });
    await t.book('2026-11-20', cancelled('2026-10-31T23:30:00-03:00', 20000)); // quedó la mitad
    await t.book('2026-11-21', cancelled('2026-11-01T00:10:00-03:00', 20000)); // ya es noviembre
    await t.book('2026-10-20', cancelled('2026-10-10T12:00:00-03:00', 40000)); // se devolvió todo
    const billed = await t.book('2026-10-05');
    const [{ id }] = (await t.bill()).emitidas;
    await Reservation.updateOne({ _id: billed._id }, cancelled('2026-10-02T12:00:00-03:00', 10000));
    expect((await t.view()).kept).toEqual([
      expect.objectContaining({ date: '2026-11-20', cancelledOn: '2026-10-31', amount: 20000 }),
    ]);
    // Al anular la factura, lo retenido de ese turno pasa a la lista.
    await t.yanina.post(`/api/invoices/${id}/credit-note`);
    expect((await t.view()).kept.map((k) => k.amount).sort()).toEqual([20000, 30000]);
  });
});
