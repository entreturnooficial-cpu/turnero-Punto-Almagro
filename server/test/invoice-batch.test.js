import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { invoiceDao } from '../src/DAO/mongo/invoice-mongo.dao.js';
import { Invoice, Reservation, Settings, User } from '../src/DAO/mongo/models/index.js';
import { crearArcaSimulado } from './support/arca-simulado.js';

/* «Facturar a todas» las pide de a una, con lo que mostró la ventana (client: BillAll.jsx). */
const H = (h) => h * 60;
const SEPTEMBER = { from: '2026-09-01', to: '2026-09-30' };
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };
const THE_12TH = { from: '2026-10-12', to: '2026-10-12' };

describe('facturar a varias, de a una', () => {
  let ctx;
  let arca;
  let users;
  let boxes;
  let yanina;
  let meanwhile; // lo que pasa mientras contesta ARCA, una vez
  beforeEach(async () => {
    arca = crearArcaSimulado({ puntosDeVenta: [3] });
    meanwhile = null;
    const fetchFn = async (...request) => {
      const happens = meanwhile;
      meanwhile = null;
      await happens?.();
      return arca.fetchFn(...request);
    };
    ctx = makeApp(
      { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      { arca: { fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') } },
    );
    ({ users, boxes } = await seed());
    await Settings.updateOne(
      {},
      { $set: { 'billing.businessName': 'Consultorio', 'billing.address': 'Calle 123' } },
    );
    yanina = await loginAs(ctx.app, 'yanina');
  });
  afterEach(() => vi.restoreAllMocks());
  const turn = (date, who = 'laura', over = {}) =>
    Reservation.create({
      tenant: users[who]._id,
      box: boxes[0]._id,
      date,
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      total: 60000,
      paid: 60000,
      status: 'confirmada',
      payments: [],
      ...over,
    });
  const view = async (range = OCTOBER) => (await yanina.get('/api/invoices').query(range)).body;
  const rows = async (range = OCTOBER) => (await view(range)).rows;
  const run = async (who, { expected, range = OCTOBER } = {}) =>
    (await yanina.post('/api/invoices/run').send({ ...range, tenant: String(users[who]._id), expected }))
      .body;
  const shown = ({ amount, reservations }) => ({ amount, reservations: reservations.map(String) });
  /** El pedido no llega y ARCA tampoco contesta cuando se le pregunta: queda en duda. */
  const cut = () => {
    arca.fallar('FECAESolicitar', 'cortar');
    arca.fallar('FECompConsultar', 'cortar');
  };
  const later = () => ctx.setNow(new Date(FIXED_NOW.getTime() + 5 * 60_000));
  const issued = async () =>
    (await Invoice.find({ status: 'emitida' }).sort({ number: 1 })).map((i) => [i.number, i.amount]);

  it('si de paso se confirma una que estaba en duda, se sabe cuál es cuál', async () => {
    await turn('2026-09-07');
    await turn('2026-10-05');
    cut();
    expect((await run('laura', { range: SEPTEMBER })).inciertas).toEqual([
      expect.objectContaining({ period: '2026-09', number: 1 }),
    ]);
    later();
    const [row] = await rows();
    const r = await run('laura', { expected: shown(row) });
    const hers = { tenantId: String(users.laura._id), name: 'Laura Gómez', pointOfSale: 3 };
    expect(r.period).toBe('2026-10');
    expect(r.emitidas).toEqual([
      expect.objectContaining({ ...hers, period: '2026-09', number: 1 }),
      expect.objectContaining({ ...hers, period: '2026-10', number: 2 }),
    ]);
    // Y si la de ahora la rechaza ARCA, también.
    await turn('2026-09-14', 'martin');
    await turn('2026-10-06', 'martin');
    cut();
    await run('martin', { range: SEPTEMBER });
    ctx.setNow(new Date(FIXED_NOW.getTime() + 15 * 60_000));
    arca.fallar('FECAESolicitar', 'rechazar', { codigo: 10015, mensaje: 'Dato mal' });
    const other = await run('martin');
    expect(other.rechazadas).toEqual([expect.objectContaining({ period: '2026-09' })]);
    expect(other.emitidas).toEqual([expect.objectContaining({ period: '2026-10', number: 3 })]);
  });

  it('de la que estaba en duda dice de quién y de qué fechas es, también si no salió', async () => {
    const old = { tenantId: String(users.laura._id), name: 'Laura Gómez', period: '2026-09' };
    await turn('2026-09-07');
    await turn('2026-10-06', 'martin');
    await turn('2026-10-06', 'laura');
    cut();
    await run('laura', { range: SEPTEMBER });
    expect((await run('martin')).inciertas).toEqual([{ ...old, number: 1 }]); // todavía es pronto para preguntar
    later();
    arca.fallar('FECAESolicitar', 'rechazar', { codigo: 10036, mensaje: 'La fecha está fuera de rango' });
    const r = await run('martin');
    expect(r.rechazadas).toEqual([{ ...old, motivo: '10036: La fecha está fuera de rango' }]);
    expect(r.emitidas).toEqual([expect.objectContaining({ name: 'Martín Ruiz', period: '2026-10' })]);

    // ARCA la hizo, pero con ese número tiene otra cosa.
    arca.fallar('FECAESolicitar', 'procesar-y-cortar');
    arca.fallar('FECompConsultar', 'cortar');
    await run('laura', { range: SEPTEMBER });
    arca.comprobantes.get('20123456786:3:11:2').datos.ImpTotal = '1.00';
    ctx.setNow(new Date(FIXED_NOW.getTime() + 15 * 60_000));
    expect((await run('laura')).revisar).toEqual([old]);
    expect((await run('laura', { range: SEPTEMBER })).revisar).toEqual([old]); // y pidiendo esa misma
  });

  it('una en duda de otras fechas se ve mires lo que mires, y en la fila de la profesional', async () => {
    await turn('2026-10-05');
    await run('laura');
    await turn('2026-10-12'); // apareció después de facturar el mes: va en otra factura
    cut();
    await run('laura', { range: THE_12TH });
    const { id } = await Invoice.findOne({ status: 'incierta' });
    const number = { pointOfSale: 3, number: 2, amount: 60000 };
    const doubt = {
      id,
      tenant: { id: String(users.laura._id), name: 'Laura Gómez' },
      ...THE_12TH,
      ...number,
    };
    const october = await view();
    expect(october.doubts).toEqual([doubt]);
    expect(october.rows[0]).toMatchObject({ reservations: [], invoice: { status: 'emitida', number: 1 } });
    expect(october.rows[0].billed).toEqual([
      expect.objectContaining({ id, status: 'incierta', ...THE_12TH, ...number, count: 1 }),
    ]);
    expect((await view(SEPTEMBER)).doubts).toEqual([doubt]); // ese mes ni siquiera tiene turnos
    // En sus fechas es la de su fila: arriba no se repite.
    const day = await view(THE_12TH);
    expect(day.rows[0].invoice).toMatchObject({ id, status: 'incierta' });
    expect(day.doubts).toEqual([]);

    later();
    await run('laura', { range: THE_12TH });
    expect((await view()).doubts).toEqual([]);
    expect((await rows())[0].billed).toEqual([expect.objectContaining({ id, status: 'emitida' })]);
  });

  it.each([
    ['mientras contesta ARCA', (act) => (meanwhile = act)],
    [
      'cuando ya se fijó, justo antes de anotarle el número',
      (act) => {
        const original = invoiceDao.reserveNumber.bind(invoiceDao);
        vi.spyOn(invoiceDao, 'reserveNumber').mockImplementationOnce(async (...args) => {
          await act();
          return original(...args);
        });
      },
    ],
  ])('si se saca uno de los turnos %s, no sale con ese turno adentro', async (_when, during) => {
    const wrong = await turn('2026-10-05', 'laura', { byAdmin: true });
    await turn('2026-10-12');
    const [row] = await rows();
    let removed;
    during(async () => {
      removed = (await yanina.post(`/api/bookings/${wrong._id}/remove-late`)).status;
    });
    const r = await run('laura', { expected: shown(row) });
    expect(removed).toBe(200);
    expect(r).toMatchObject({
      emitidas: [],
      sinIntentar: [{ motivo: 'Cambió mientras se facturaba: volvé a facturar' }],
    });
    expect(arca.cuantos('FECAESolicitar')).toBe(0);
    expect(await view()).toMatchObject({ doubts: [], creditNotesDue: [] });
    expect((await run('laura')).emitidas).toHaveLength(1); // con el que quedó
    expect(await issued()).toEqual([[1, 60000]]);
  });

  it('de una en duda, lo que mostró la ventana es lo que quedó guardado en ella', async () => {
    const first = await turn('2026-10-05');
    cut();
    await run('laura');
    await turn('2026-10-12'); // uno que se anotó después: no está en la que quedó en duda
    const [{ invoice }] = await rows();
    const expected = { amount: 60000, reservations: [String(first._id)] };
    expect(shown(invoice)).toEqual(expected);
    expect((await run('laura', { expected: { ...expected, amount: 120000 } })).error.codigo).toBe(
      'cambio_desde_el_cartel',
    );
    later();
    expect((await run('laura', { expected })).emitidas).toHaveLength(1);
    expect(await issued()).toEqual([[1, 60000]]);
  });

  it('si en el medio la resolvieron desde otro lado, no se factura lo que la ventana no mostró', async () => {
    const first = await turn('2026-10-05');
    cut();
    await run('laura');
    const expected = { amount: 60000, reservations: [String(first._id)] };
    const late = await turn('2026-10-12');
    await Invoice.updateOne({}, { status: 'rechazada' });
    const r = await run('laura', { expected }); // ahora le tocarían los dos turnos
    expect(r.error.codigo).toBe('cambio_desde_el_cartel');
    expect(await issued()).toEqual([]);
    // Con los mismos turnos que mostró, sí.
    await Reservation.deleteOne({ _id: late._id });
    expect((await run('laura', { expected })).emitidas).toHaveLength(1);
    expect(await issued()).toEqual([[1, 60000]]);
  });

  it('con dos pestañas a la vez, a cada una le sale una sola factura', async () => {
    await User.updateOne({ _id: users.martin._id }, { cuit: '20123456786', ivaCondition: 'monotributo' });
    await turn('2026-10-05');
    await turn('2026-10-06', 'martin');
    const list = (await rows()).map((row) => [row.tenant.id, shown(row)]);
    expect(list).toHaveLength(2);
    const tab = async () => {
      for (const [tenant, expected] of list)
        await yanina.post('/api/invoices/run').send({ ...OCTOBER, tenant, expected });
    };
    await Promise.all([tab(), tab()]);
    await tab(); // las que hayan encontrado la numeración ocupada
    // La que llega tarde se entera de que ya está hecha, no de que «cambiaron los turnos».
    expect((await run('laura', { expected: list[0][1] })).error).toEqual({
      codigo: 'cambio_desde_el_cartel',
      mensaje: expect.stringMatching(/^Ya no le queda nada por facturar en estas fechas/),
    });
    expect(await issued()).toEqual([
      [1, 60000],
      [2, 60000],
    ]);
    expect(arca.comprobantes.size).toBe(2);
  });
});
