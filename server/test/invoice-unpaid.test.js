import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Invoice, Reservation, Settings } from '../src/DAO/mongo/models/index.js';
import { invoiceDao } from '../src/DAO/mongo/invoice-mongo.dao.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';

const H = (h) => h * 60;
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };

describe('facturar: lo que falta cobrar, y por qué no salió', () => {
  let ctx;
  let arca;
  let users;
  let boxes;
  let yanina;
  beforeEach(async () => {
    arca = crearArcaSimulado({ puntosDeVenta: [3] });
    ctx = makeApp(
      { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      { arca: { fetchFn: arca.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') } },
    );
    ({ users, boxes } = await seed());
    await Settings.updateOne(
      {},
      { $set: { 'billing.businessName': 'Consultorio', 'billing.address': 'Calle 123' } },
    );
    yanina = await loginAs(ctx.app, 'yanina');
  });
  const turn = (date, paid, over = {}) =>
    Reservation.create({
      tenant: users.laura._id,
      box: boxes[0]._id,
      date,
      start: H(8),
      end: H(12),
      payType: 'sena',
      method: 'mp',
      total: 60000,
      paid,
      status: 'confirmada',
      payments: [],
      ...over,
    });
  const rows = async (range = OCTOBER) => (await yanina.get('/api/invoices').query(range)).body.rows;
  const bill = async (who, range = OCTOBER) =>
    (await yanina.post('/api/invoices/run').send({ ...range, tenant: String(users[who]._id) })).body;

  it('cada fila dice cuánto de lo que se va a facturar todavía no se cobró; se factura igual el total', async () => {
    await turn('2026-10-05', 0);
    await turn('2026-10-12', 30000);
    await turn('2026-10-19', 60000);
    await turn('2026-10-20', 60000, { tenant: users.martin._id });
    const [laura, martin] = (await rows()).sort((a, b) => a.tenant.name.localeCompare(b.tenant.name));
    expect(laura).toMatchObject({ amount: 180000, unpaid: 90000 });
    expect(martin).toMatchObject({ amount: 60000, unpaid: 0 });

    // Lo que ya está en una factura no cuenta: es de lo que falta facturar.
    expect((await bill('laura', { from: '2026-10-01', to: '2026-10-07' })).emitidas).toHaveLength(1);
    const rest = (await rows()).find((r) => r.tenant.name === 'Laura Gómez');
    expect(rest).toMatchObject({ amount: 120000, allAmount: 180000, unpaid: 30000 });
    expect((await bill('laura')).emitidas).toHaveLength(1);
    expect((await rows()).find((r) => r.tenant.name === 'Laura Gómez')).toMatchObject({
      amount: 0,
      unpaid: 0,
    });
    expect((await Invoice.find()).map((i) => i.amount).sort()).toEqual([120000, 60000]);
  });

  it('si ARCA no contesta lo dice sin nombres técnicos, y qué hacer', async () => {
    await turn('2026-10-05', 60000);
    arca.fallar('FECompUltimoAutorizado', 'cortar');
    const run = await bill('laura');
    expect(run.emitidas).toHaveLength(0);
    expect(run.error).toEqual({
      codigo: 'sin_respuesta',
      mensaje: 'ARCA no respondió. Probá de nuevo en unos minutos',
    });
    arca.fallar('FEDummy', 'cortar');
    const test = (await yanina.post('/api/invoices/test')).body;
    expect(test).toMatchObject({ ok: false, error: { mensaje: expect.not.stringMatching(/Error/) } });
    expect((await bill('laura')).emitidas).toHaveLength(1);
  });

  it('una falla del sistema no muestra el mensaje de la base', async () => {
    await turn('2026-10-05', 60000);
    const { reserveNumber } = invoiceDao;
    invoiceDao.reserveNumber = async () => {
      throw new TypeError("Cannot read properties of null (reading 'status')");
    };
    try {
      expect((await bill('laura')).error).toEqual({
        codigo: 'falla',
        mensaje: 'Algo falló en el sistema. Probá de nuevo en unos minutos',
      });
    } finally {
      delete invoiceDao.reserveNumber;
      expect(invoiceDao.reserveNumber).toBe(reserveNumber);
    }
  });

  it('con una factura en duda, a las demás les dice cuál hay que confirmar antes', async () => {
    await turn('2026-10-05', 60000);
    await turn('2026-10-06', 60000, { tenant: users.martin._id });
    arca.fallar('FECAESolicitar', 'cortar');
    arca.fallar('FECompConsultar', 'cortar');
    expect((await bill('laura')).inciertas).toHaveLength(1);
    const martin = await bill('martin'); // enseguida: todavía no se le puede preguntar a ARCA
    expect(martin.emitidas).toHaveLength(0);
    expect(martin.sinIntentar).toEqual([
      {
        tenantId: String(users.martin._id),
        motivo:
          'Primero hay que confirmar con ARCA la factura de Laura Gómez, que quedó en duda. Probá de nuevo en unos minutos',
      },
    ]);
    ctx.setNow(new Date(FIXED_NOW.getTime() + 5 * 60_000));
    expect((await bill('martin')).emitidas).toHaveLength(2); // confirma la de Laura y hace la suya
  });
});

describe('el PDF con textos largos', () => {
  const W = (n) => 'CONSULTORIOS LA MAYUSCULA '.repeat(20).slice(0, n);
  const MACHINE = 'Equipo de depilación definitiva con láser de diodo Soprano XL'; // 60 letras, lo más que se acepta
  const item = (day, machines = [], space = 'Consultorio grande del primer piso') => ({
    date: `2026-12-${String(day).padStart(2, '0')}`,
    space,
    start: H(8),
    end: H(12),
    hours: 4,
    machines,
    amount: 60000,
  });
  const invoice = (over) => ({
    period: '2026-12',
    env: 'prueba',
    emitterCuit: '27123456780',
    pointOfSale: 4,
    number: 12,
    cae: '86471000000117',
    caeDue: '2027-01-11',
    hours: 4,
    receptorName: 'GOMEZ LAURA',
    printed: { tenantAddress: 'Calle 1', businessName: 'Yani', businessAddress: 'Calle 2' },
    comprobante: { tipo: 11, fecha: '2027-01-01', docTipo: 80, docNro: '27301112225', total: 60000 },
    items: [item(1)],
    ...over,
  });
  /** Los textos de la página con su lugar y su letra: [{ text, x, y, size }]. y es la distancia desde arriba. */
  async function texts(inv) {
    const pdf = await renderInvoicesPdf([{ invoice: inv, tenant: {}, billing: {} }], { compress: false });
    const list = [];
    for (const [, block] of pdf.toString('latin1').matchAll(/BT\n([\s\S]*?)\nET/g)) {
      const [, x, y] = /1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/.exec(block);
      const size = Number(/\/F\d+ ([\d.]+) Tf/.exec(block)[1]);
      const text = [...block.matchAll(/<([0-9a-f]+)>/gi)]
        .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
        .join('');
      list.push({ text, x: Number(x), y: 841.89 - Number(y) - size, size });
    }
    return list;
  }
  /** Ninguno de los renglones que arrancan entre esos dos lugares empieza antes de que termine el anterior. */
  function expectApart(list, from, to) {
    const column = list.filter((t) => t.x >= from && t.x <= to).sort((a, b) => a.y - b.y);
    expect(column.length).toBeGreaterThan(2);
    for (let i = 1; i < column.length; i++)
      expect(
        column[i].y - column[i - 1].y,
        `«${column[i].text}» pisa «${column[i - 1].text}»`,
      ).toBeGreaterThan(column[i - 1].size);
  }
  const all = (list) => list.map((t) => t.text).join('');

  it('la razón social, los nombres y los domicilios más largos no se enciman con lo de abajo', async () => {
    const list = await texts(
      invoice({
        receptorName: W(120),
        printed: { tenantAddress: W(200), businessName: W(120), businessAddress: W(200) },
      }),
    );
    expectApart(list, 45, 48);
    expectApart(list, 260, 320); // el nombre de la profesional y, abajo, la condición de venta
    expect(all(list)).toContain('Condición frente al IVA: Responsable Monotributo');
  });

  it('un detalle que no entra en su renglón sigue abajo, entero, y corre a los demás', async () => {
    const items = [item(1, [MACHINE, MACHINE]), item(2), item(3, [MACHINE]), item(4)];
    const list = await texts(invoice({ items }));
    expectApart(list, 43, 48);
    expect(all(list).replace(/\s/g, '').split(MACHINE.replace(/\s/g, '')).length - 1).toBe(3); // no se cortó ninguno
    const bottom = (text) => list.find((t) => t.text.startsWith(text)).y;
    expect(bottom('Subtotal: ')).toBeGreaterThan(Math.max(...list.filter((t) => t.x === 43).map((t) => t.y)));
  });

  it('veintidós turnos de un renglón siguen detallados; si no entran arriba del código QR, van sumados', async () => {
    const count = async (n, machines) => {
      const items = Array.from({ length: n }, (_, i) => item(i + 1, machines, 'Gabinete'));
      const list = await texts(invoice({ items }));
      expect(
        Math.max(...list.filter((t) => t.text.startsWith('Importe total')).map((t) => t.y)),
      ).toBeLessThan(665);
      return list.filter((t) => t.text === 'horas').length;
    };
    expect(await count(22)).toBe(22);
    expect(await count(23)).toBe(1);
    expect(await count(12, [MACHINE])).toBe(12);
    expect(await count(13, [MACHINE])).toBe(1);
  });
});
