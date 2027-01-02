import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Notification, Refund, Reservation } from '../src/DAO/mongo/models/index.js';
import { reservationDao } from '../src/DAO/mongo/reservation-mongo.dao.js';

/*
 * Registrar juntos los saldos que una profesional pagó en persona: entran todos o ninguno, una sola vez y con un solo mail.
 * "Hoy" es el miércoles 25/11/2026 a las 10:00. Laura dejó la seña de cuatro jueves ($ 40.000 cada turno, la mitad pagada).
 */
const at = (hour) => hour * 60;
const WEEKS = ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24'];

let ctx, box, laura, martin, yanina, turns;

beforeEach(async () => {
  ctx = makeApp();
  const { boxes } = await seed();
  box = String(boxes[1]._id);
  laura = await loginAs(ctx.app, 'laura');
  martin = await loginAs(ctx.app, 'martin');
  yanina = await loginAs(ctx.app, 'yanina');
  turns = await depositFor(laura, WEEKS);
  ctx.mailer.sent.length = 0;
});
afterEach(() => vi.restoreAllMocks());

const approve = (who, checkout) => who.post(`/api/payments/simulated/${checkout.id}`).send({ approve: true });
/** Reserva esos días con seña y la paga. Devuelve los números de los turnos. */
async function depositFor(who, dates, over = {}) {
  const { status, body } = await who.post('/api/bookings').send({
    boxId: box,
    dates,
    start: at(8),
    end: at(12),
    payType: 'sena',
    acceptTerms: true,
    termsVersion: 1,
    ...over,
  });
  expect(status, JSON.stringify(body)).toBe(201);
  await approve(who, body.checkout);
  return body.reservations.map((r) => r.id);
}
const register = (items, who = yanina) => who.post('/api/bookings/balances').send({ items });
const owing = (ids, amount = 20000) => ids.map((id) => ({ id, amount }));
const saved = (id) => Reservation.findById(id).lean();
const cashOf = async (id) => (await saved(id)).payments.filter((p) => p.method === 'efectivo');
const mailsTo = (who) => ctx.mailer.to(`${who}@demo.com`);
/** Hace algo justo antes de anotar el turno número n, con la lista ya revisada. */
function beforeTurn(n, action) {
  const original = reservationDao.settleBalance.bind(reservationDao);
  let count = 0;
  vi.spyOn(reservationDao, 'settleBalance').mockImplementation(async (...args) => {
    if (++count === n) await action();
    return original(...args);
  });
}
/** No quedó registrado nada: la seña sigue siendo lo único que pagó, y no salió ningún mail. */
async function expectNothing(ids) {
  for (const id of ids) {
    const r = await saved(id);
    expect([r.paid, r.payments.map((p) => p.kind)]).toEqual([20000, ['sena']]);
  }
  expect(ctx.mailer.sent).toEqual([]);
}

describe('registrar varios saldos juntos', () => {
  it('quedan todos pagados, cada turno con su pago a la misma hora, y sale un solo mail con los montos', async () => {
    beforeTurn(3, () => ctx.setNow(new Date(FIXED_NOW.getTime() + 1500))); // anotarlos lleva un rato
    const res = await register(owing(turns));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.mailed).toBe(true);
    expect(res.body.reservations.map((r) => [r.date, r.paid, r.balance])).toEqual(
      WEEKS.map((date) => [date, 40000, 0]),
    );
    const payments = [];
    for (const id of turns) {
      const r = await saved(id);
      expect(r).toMatchObject({ status: 'confirmada', paid: 40000, total: 40000 });
      expect(r.payments.map((p) => p.kind)).toEqual(['sena', 'saldo']);
      payments.push(r.payments[1]);
    }
    for (const p of payments)
      expect(p).toMatchObject({ method: 'efectivo', amount: 20000, status: 'aprobado', at: FIXED_NOW });

    const [mail, ...more] = mailsTo('laura');
    expect(more).toEqual([]);
    expect(mail.subject).toBe('Pago de los saldos registrado · 4 turnos desde el jue 3/12, 8 a 12 h');
    expect(mail.text).toContain('\n• Box 2 · Jueves 3 de diciembre · 08:00 a 12:00 · $20.000\n');
    expect(mail.text).toContain(
      '\n• Box 2 · Jueves 24 de diciembre · 08:00 a 12:00 · $20.000\n\nTotal: $80.000.',
    );
    expect(mailsTo('yanina')).toEqual([]); // lo registró ella
    expect(await Notification.countDocuments({ text: /^Pago de los saldos/ })).toBe(1);

    const { balances } = (await yanina.get('/api/stats')).body;
    expect(balances.filter((r) => turns.includes(r.id))).toEqual([]);
  });

  it('solo los que marcó; los otros se siguen debiendo', async () => {
    expect((await register(owing(turns.slice(1, 3)))).status).toBe(200);
    expect(await Promise.all(turns.map(async (id) => (await saved(id)).paid))).toEqual([
      20000, 40000, 40000, 20000,
    ]);
    expect(mailsTo('laura')[0].text).toContain('Total: $40.000.');
  });

  it('con uno solo, el mail es el de siempre', async () => {
    expect((await register(owing(turns.slice(0, 1)))).status).toBe(200);
    expect(mailsTo('laura').map((m) => m.subject)).toEqual([
      'Pago del saldo registrado · Jue 3/12, 8 a 12 h',
    ]);
    expect(mailsTo('laura')[0].text).toContain('Registramos el pago del saldo ($20.000) de tu reserva');
  });

  it('también con montos distintos, de días que ya pasaron y de un turno del que no había pagado nada', async () => {
    const { tenant } = await saved(turns[0]);
    const base = { tenant, box, start: at(12), end: at(16), payType: 'sena', status: 'confirmada' };
    const past = await Reservation.create({
      ...base,
      date: '2026-11-10',
      method: 'mp',
      total: 30000,
      paid: 10000,
    });
    const unpaid = await Reservation.create({
      ...base,
      date: '2026-12-04',
      method: 'efectivo',
      total: 55000,
      byAdmin: true,
    });
    const items = [
      { id: unpaid.id, amount: 55000 },
      { id: turns[0], amount: 20000 },
      { id: past.id, amount: 20000 },
    ];
    expect((await register(items)).status).toBe(200);
    expect((await saved(unpaid._id)).paid).toBe(55000);
    expect((await saved(past._id)).paid).toBe(30000);
    const [mail] = mailsTo('laura');
    // Por fecha, aunque se hayan marcado en otro orden.
    expect(mail.text.match(/(?<=^• .* · )\$[\d.]+$/gm)).toEqual(['$20.000', '$20.000', '$55.000']);
    expect(mail.text).toContain('Total: $95.000.');
  });

  it('si el mail no salió, lo dice: el pago queda registrado igual', async () => {
    ctx.services.mailer.send = async () => ({ provider: 'consola', ok: false, error: 'sin saldo' });
    const res = await register(owing(turns));
    expect(res.body.mailed).toBe(false);
    expect((await saved(turns[3])).paid).toBe(40000);
  });
});

describe('si algo cambió mientras miraba la lista, no se registra ninguno y dice qué', () => {
  const messageOf = async (items) => {
    ctx.mailer.sent.length = 0;
    const { status, body } = await register(items);
    expect(status).toBe(409);
    return body.error.message;
  };
  const others = () => [turns[0], turns[1], turns[3]];

  it('uno lo pagó por Mercado Pago', async () => {
    const { checkout } = (await laura.post(`/api/bookings/${turns[2]}/balance`).send({})).body;
    await approve(laura, checkout);
    expect(await messageOf(owing(turns))).toBe(
      'No se registró ninguno: el saldo del jue 17/12 ya está pagado. Volvé y revisá la lista.',
    );
    await expectNothing(others());
    expect(await cashOf(turns[2])).toEqual([]);
  });

  it('uno se canceló', async () => {
    await yanina.post(`/api/bookings/${turns[2]}/cancel`);
    expect(await messageOf(owing(turns))).toMatch(
      /^No se registró ninguno: el turno del jue 17\/12 se canceló\./,
    );
    await expectNothing(others());
    expect((await saved(turns[2])).paid).toBe(20000);
  });

  it('uno cambió de precio', async () => {
    await Reservation.updateOne({ _id: turns[2] }, { total: 30000 });
    expect(await messageOf(owing(turns))).toMatch(/: el saldo del jue 17\/12 ahora es de \$10\.000\./);
    await expectNothing(turns);
    // Con uno solo también: si no, se anotaba un monto que ella no vio.
    expect(await messageOf(owing([turns[2]]))).toMatch(
      /^No se registró el pago: el saldo del jue 17\/12 ahora es/,
    );
    await expectNothing(turns);
  });

  it('ya estaban todos registrados (volvió a tocar, o la respuesta se había perdido)', async () => {
    await register(owing(turns));
    expect(await messageOf(owing(turns))).toBe('Esos saldos ya están pagados: no se registró nada más.');
    expect(await messageOf(owing([turns[0]]))).toBe('Ese saldo ya está pagado: no se registró nada más.');
    for (const id of turns) expect(await cashOf(id)).toHaveLength(1);
    expect(ctx.mailer.sent).toEqual([]);
  });
});

describe('nunca queda la mitad ni se registra dos veces', () => {
  const payOnline = async (id) => {
    const { checkout } = (await laura.post(`/api/bookings/${id}/balance`).send({})).body;
    return () => approve(laura, checkout);
  };

  it('si falla por la mitad, no queda ninguno', async () => {
    beforeTurn(3, () => {
      throw new Error('se cortó la base');
    });
    expect((await register(owing(turns))).status).toBe(500);
    await expectNothing(turns);
  });

  it('con la misma lista en dos pestañas a la vez, la registra una sola', async () => {
    const both = await Promise.all([register(owing(turns)), register(owing(turns))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    for (const id of turns) {
      expect((await saved(id)).paid).toBe(40000);
      expect(await cashOf(id)).toHaveLength(1);
    }
    expect(mailsTo('laura')).toHaveLength(1);
  });

  it('si las dos listas comparten un turno, entra una entera y la otra nada', async () => {
    const [first, second] = [turns.slice(0, 3), turns.slice(2)];
    const [a, b] = await Promise.all([register(owing(first)), register(owing(second))]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winners = a.status === 200 ? first : second;
    for (const id of turns) expect((await cashOf(id)).length, id).toBe(winners.includes(id) ? 1 : 0);
  });

  it('a la vez con el botón del detalle, que registra uno solo', async () => {
    const [all, one] = await Promise.all([
      register(owing(turns)),
      yanina.post(`/api/bookings/${turns[3]}/balance`).send({ method: 'efectivo' }),
    ]);
    expect(await cashOf(turns[3])).toHaveLength(1);
    expect((await saved(turns[3])).paid).toBe(40000);
    // Entró uno de los dos; el otro avisa.
    expect([all.status === 200, one.status === 200].filter(Boolean)).toHaveLength(1);
    for (const id of turns.slice(0, 3)) expect(await cashOf(id)).toHaveLength(all.status === 200 ? 1 : 0);
  });

  it('si Laura paga uno por Mercado Pago justo en el medio, vale ese pago y no se registra ninguno', async () => {
    beforeTurn(4, await payOnline(turns[3]));
    const res = await register(owing(turns));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/el saldo del jue 24\/12 ya está pagado/);
    for (const id of turns) expect(await cashOf(id)).toEqual([]);
    const last = await saved(turns[3]);
    expect([last.paid, last.payments.map((p) => p.method)]).toEqual([40000, ['mp', 'mp']]);
    expect(await Refund.countDocuments()).toBe(0);
    expect(mailsTo('laura').map((m) => m.subject)).toEqual([
      'Pago del saldo registrado · Jue 24/12, 8 a 12 h', // el de Mercado Pago
    ]);
  });

  it('si el pago de Mercado Pago llega cuando el efectivo ya se está anotando, ese vuelve entero', async () => {
    const pay = await payOnline(turns[0]);
    let online;
    beforeTurn(2, async () => {
      online = pay();
      await new Promise((done) => setTimeout(done, 300)); // el primero ya está anotado, sin confirmar: el pago espera
    });
    const res = await register(owing(turns));
    expect(res.status).toBe(200);
    expect((await online).body.checkout.status).toBe('saldo_de_mas');
    const first = await saved(turns[0]);
    expect([first.paid, first.payments.map((p) => p.method)]).toEqual([40000, ['mp', 'efectivo']]);
    expect(await Refund.find({ reason: 'sobrante' }).lean()).toMatchObject([
      { amount: 20000, status: 'hecha' },
    ]);
  });
});

it('un saldo leído antes de que cambiara el precio no se registra por el monto de antes', async () => {
  const payment = { kind: 'saldo', method: 'efectivo', amount: 20000, status: 'aprobado', at: new Date() };
  await Reservation.updateOne({ _id: turns[0] }, { total: 30000 });
  expect(await reservationDao.settleBalance(turns[0], 20000, 40000, payment)).toBeNull();
  expect((await saved(turns[0])).paid).toBe(20000);
});

describe('qué se puede mandar', () => {
  it('son de una sola persona', async () => {
    const [other] = await depositFor(martin, ['2026-12-11']);
    ctx.mailer.sent.length = 0;
    const res = await register(owing([...turns, other]));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Registrá juntos solo los turnos de una misma persona.');
    await expectNothing([...turns, other]);
  });

  it('de uno a cincuenta, sin repetidos, con el saldo que se mostró', async () => {
    const [a] = turns;
    const many = Array.from({ length: 51 }, (_, i) => ({ id: String(i).padStart(24, '0'), amount: 1 }));
    for (const [items, message] of [
      [undefined, 'Elegí al menos un turno.'],
      [[], 'Elegí al menos un turno.'],
      [many, 'Se registran hasta 50 turnos juntos: hacelo en dos veces.'],
      [owing([a, a]), 'Hay turnos repetidos.'],
      [owing([a, a.toUpperCase()]), 'Hay turnos repetidos.'],
      [[{ id: a }], 'Falta completar un dato.'],
      [owing([a], 0), 'Ese turno no tiene saldo pendiente.'],
      [owing([a], -20000), 'Ese turno no tiene saldo pendiente.'],
      [owing(['x']), 'El identificador no es válido.'],
      [[{ id: a, amount: 20000, method: 'mp' }], /La página cambió/],
    ]) {
      const res = await register(items);
      expect(res.status, JSON.stringify(items)).toBe(400);
      expect(res.body.error.message).toMatch(message);
    }
    expect((await register(owing(['f'.repeat(24)]))).status).toBe(404);
    await expectNothing(turns);
  });

  it('solo la administradora', async () => {
    expect((await register(owing(turns), laura)).status).toBe(403);
    expect((await register(owing(turns), request(ctx.app))).status).toBe(401);
    await expectNothing(turns);
  });
});
