import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Machine, Refund, Reservation, User } from '../src/DAO/mongo/models/index.js';
import { localNow } from '../src/utils/time.util.js';

/*
 * «Lo que entró y lo que se devolvió»: cada mes cuenta lo que se pagó y se devolvió en esos días, en hora de Argentina,
 * aunque el turno sea de otro mes. Cada turno de 4 horas sale $ 40.000 y la seña es la mitad.
 */
const min = (hour) => hour * 60;
/** Un momento en hora de Argentina: art('11-30 23:58') → 2026-12-01T02:58:00Z. */
const art = (when, year = 2026) => new Date(`${year}-${when.replace(' ', 'T')}:00-03:00`);

/** Mercado Pago de mentira. stuck: la cuenta no tiene saldo para devolver. */
function fakeMercadoPago() {
  const mp = { stuck: false };
  mp.createPreference = async () => ({ id: 'pref-1', init_point: 'https://mp.test/pagar' });
  mp.searchPayments = async () => [];
  mp.refundPayment = async (paymentId) => {
    if (mp.stuck) throw new Error('insufficient balance');
    return { id: `dev-${paymentId}`, status: 'approved' };
  };
  return mp;
}

let ctx, mp, boxes, users, who;

beforeEach(async () => {
  mp = fakeMercadoPago();
  ctx = makeApp({}, { mp });
  ({ boxes, users } = await seed());
  await Reservation.deleteMany({});
  who = {};
  for (const name of ['laura', 'martin', 'sofia', 'yanina']) who[name] = await loginAs(ctx.app, name);
});

const monthOf = async (month, as = who.yanina) => as.get(`/api/payments/history?month=${month}`);
/** Cada renglón en una línea: «30/11 + seña…», para comparar todo de un vistazo. */
const linesOf = ({ entries }) =>
  entries.map((e) =>
    [
      localNow(new Date(e.at)).date.slice(5),
      e.type === 'in' ? '+' : '-',
      e.what,
      e.method,
      e.amount,
      e.tenant?.name ?? 'nadie',
      e.turns.map((t) => t.date.slice(5)).join(','),
    ].join(' '),
  );
const ok = (res, status = 200) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
};

/** Mercado Pago avisa que se aprobó el pago de un cobro. */
const pay = (checkout, id) =>
  ctx.services.paymentsService.applyPayment({
    id,
    status: 'approved',
    transaction_amount: checkout.amount,
    currency_id: 'ARS',
    external_reference: checkout.id,
  });
async function bookAndPay(name, dates, payType, paymentId, over = {}) {
  const body = ok(
    await who[name].post('/api/bookings').send({
      boxId: String(boxes[1]._id),
      dates,
      start: min(8),
      end: min(12),
      payType,
      acceptTerms: true,
      termsVersion: 1,
      ...over,
    }),
    201,
  );
  await pay(body.checkout, paymentId);
  return { ids: body.reservations.map((r) => r.id), checkout: body.checkout };
}
/** Un turno guardado como sea, con sus pagos. */
const turn = (name, date, payments, over = {}) =>
  Reservation.create({
    tenant: users[name]._id,
    box: boxes[0]._id,
    date,
    start: min(8),
    end: min(12),
    payType: 'total',
    method: 'mp',
    total: 40000,
    paid: 40000,
    status: 'confirmada',
    payments: payments.map((p) => ({ kind: 'total', method: 'mp', amount: 40000, status: 'aprobado', ...p })),
    ...over,
  });

it('pagos y devoluciones de todo tipo: cada uno en el mes en que se movió la plata, en hora de Argentina', async () => {
  const THURSDAYS = ['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28'];

  /* ---------- Noviembre, a último momento ---------- */
  ctx.setNow(art('11-30 23:57'));
  const hers = await bookAndPay('laura', THURSDAYS, 'sena', '9001');
  // Paga otra vez con el mismo link: ese pago no corresponde.
  ctx.setNow(art('11-30 23:58'));
  mp.stuck = true;
  await pay(hers.checkout, '9002');
  await Refund.collection.updateOne({ reason: 'sobrante' }, { $set: { createdAt: art('11-30 23:58') } });
  ctx.setNow(new Date(art('12-01 00:00') - 1));
  const his = await bookAndPay('martin', ['2027-01-08'], 'total', '9003');

  /* ---------- Diciembre, desde el primer instante ---------- */
  ctx.setNow(art('12-01 00:00'));
  const sofia = await bookAndPay('sofia', ['2027-01-09'], 'total', '9004');
  mp.stuck = false;
  ctx.setNow(art('12-01 00:10')); // en Londres ya son las 3: el servidor está en otro huso
  await ctx.services.jobsService.processRefunds();

  ctx.setNow(art('12-02 11:00'));
  ok(
    await who.yanina
      .post('/api/bookings/balances')
      .send({ items: hers.ids.slice(0, 3).map((id) => ({ id, amount: 20000 })) }),
  );
  ctx.setNow(art('12-03 11:00'));
  await pay(ok(await who.laura.post(`/api/bookings/${hers.ids[3]}/balance`).send({})).checkout, '9005');

  ctx.setNow(art('12-04 11:00'));
  const laser = String((await Machine.findOne({ name: 'Depiladora láser' }))._id);
  const rent = { machineId: laser, start: min(8), end: min(10) };
  await pay(
    ok(await who.laura.post(`/api/bookings/${hers.ids[0]}/machines`).send(rent), 201).checkout,
    '9006',
  );
  ctx.setNow(art('12-05 11:00'));
  ok(await who.laura.post(`/api/bookings/${hers.ids[0]}/machines/${laser}/remove`).send({ start: min(8) }));

  ctx.setNow(art('12-06 11:00'));
  ok(await who.martin.post(`/api/bookings/${his.ids[0]}/cancel`));
  // A Sofía no se le pudo devolver: esa plata sigue en la cuenta.
  ctx.setNow(art('12-07 11:00'));
  mp.stuck = true;
  ok(await who.sofia.post(`/api/bookings/${sofia.ids[0]}/cancel`));

  ctx.setNow(art('12-31 23:59'));
  const cash = ok(
    await who.yanina.post('/api/bookings/admin').send({
      tenantId: String(users.martin._id),
      boxId: String(boxes[1]._id),
      date: '2027-01-20',
      start: min(8),
      end: min(12),
      charge: 'total',
    }),
    201,
  ).reservation;

  /* ---------- Enero ---------- */
  ctx.setNow(art('01-01 00:00', 2027));
  // Lo pasa a un consultorio más barato: la diferencia la tiene que devolver ella, en mano.
  ok(await who.yanina.patch(`/api/boxes/${boxes[2]._id}`).send({ pricePerHour: 7500 }));
  const cheaper = { boxId: String(boxes[2]._id), date: '2027-01-20', start: min(8), end: min(12) };
  ok(await who.yanina.post(`/api/bookings/${cash.id}/reschedule`).send({ ...cheaper, newTotal: 30000 }));
  const before = ok(await monthOf('2027-01'));
  ctx.setNow(art('01-02 11:00', 2027));
  const pending = ok(await who.yanina.get('/api/refunds')).refunds;
  expect(pending).toMatchObject([
    { tenant: { name: 'Sofía Benítez' }, reservation: { date: '2027-01-09', box: { name: 'Box 2' } } },
    { tenant: { name: 'Martín Ruiz' }, reservation: { date: '2027-01-20', box: { name: 'Box 3' } } },
  ]);
  for (const { id } of pending) {
    ok(await who.yanina.post(`/api/refunds/${id}/done`));
    ctx.setNow(art('01-03 11:00', 2027));
  }

  const november = ok(await monthOf('2026-11'));
  expect(linesOf(november)).toEqual([
    '11-30 + total mp 40000 Martín Ruiz 01-08', // después lo canceló, pero ese día entró
    '11-30 + sobrante mp 80000 Laura Gómez ',
    '11-30 + sena mp 80000 Laura Gómez 01-07,01-14,01-21,01-28',
  ]);
  expect(november).toMatchObject({ month: '2026-11', in: 200000, out: 0 });

  const december = ok(await monthOf('2026-12'));
  expect(linesOf(december)).toEqual([
    '12-31 + total efectivo 40000 Martín Ruiz 01-20',
    '12-06 - cancelacion mp 40000 Martín Ruiz 01-08',
    '12-05 - maquina mp 10000 Laura Gómez 01-07',
    '12-04 + maquina mp 10000 Laura Gómez 01-07',
    '12-03 + saldo mp 20000 Laura Gómez 01-28',
    '12-02 + saldo efectivo 60000 Laura Gómez 01-07,01-14,01-21',
    '12-01 - sobrante mp 80000 Laura Gómez ',
    '12-01 + total mp 40000 Sofía Benítez 01-09',
  ]);
  expect(december).toMatchObject({ in: 170000, out: 130000 });
  expect(december.entries[1].turns).toEqual([
    { id: his.ids[0], date: '2027-01-08', start: min(8), end: min(12), box: { name: 'Box 2' } },
  ]);

  // Hasta que no las hizo, no figuraban; cada una el día en que dijo «Ya la devolví».
  expect(before).toEqual({ month: '2027-01', in: 0, out: 0, entries: [] });
  const january = ok(await monthOf('2027-01'));
  expect(linesOf(january)).toEqual([
    '01-03 - cambio_box efectivo 10000 Martín Ruiz 01-20',
    '01-02 - cancelacion mp 40000 Sofía Benítez 01-09',
  ]);
  expect(january).toMatchObject({ in: 0, out: 50000 });
});

describe('los renglones', () => {
  const nov = (day, time = '10:00') => art(`11-${day} ${time}`);

  it('lo que se pagó junto va en un renglón, con lo de cada turno: el mismo pago de Mercado Pago o el mismo efectivo', async () => {
    const mpPayment = { mpPaymentId: '7001', at: nov('20'), amount: 20000, kind: 'sena' };
    const cash = { method: 'efectivo', at: nov('21') };
    await turn('laura', '2026-12-17', [mpPayment, cash]);
    await turn('laura', '2026-12-10', [{ ...mpPayment, amount: 15000 }, cash], { box: boxes[1]._id });
    await turn('laura', '2026-12-18', [{ ...cash, at: new Date(nov('21').getTime() + 1) }]); // en otro momento
    await turn('martin', '2026-12-18', [cash]); // a la misma hora, otra persona
    await turn('martin', '2026-12-19', [{ ...mpPayment, mpPaymentId: '7002' }]);
    // De antes de que se guardara el número de pago: no se sabe si fueron juntos.
    await turn('sofia', '2026-12-18', [{ at: nov('19') }]);
    await turn('sofia', '2026-12-19', [{ at: nov('19') }]);

    const body = ok(await monthOf('2026-11'));
    const lines = linesOf(body);
    expect(lines.slice(0, 2).sort()).toEqual([
      '11-21 + total efectivo 40000 Laura Gómez 12-18',
      '11-21 + total efectivo 80000 Laura Gómez 12-10,12-17',
    ]);
    expect(lines.filter((l) => l.startsWith('11-21')).length).toBe(3);
    expect(lines.slice(3, 5).sort()).toEqual([
      '11-20 + sena mp 20000 Martín Ruiz 12-19',
      '11-20 + sena mp 35000 Laura Gómez 12-10,12-17',
    ]);
    expect(lines.slice(5)).toEqual([
      '11-19 + total mp 40000 Sofía Benítez 12-18',
      '11-19 + total mp 40000 Sofía Benítez 12-19',
    ]);
    const together = body.entries.find((e) => e.amount === 35000);
    expect(together.turns).toEqual([
      {
        id: expect.any(String),
        date: '2026-12-10',
        start: 480,
        end: 720,
        box: { name: 'Box 2' },
        amount: 15000,
      },
      {
        id: expect.any(String),
        date: '2026-12-17',
        start: 480,
        end: 720,
        box: { name: 'Box 1' },
        amount: 20000,
      },
    ]);
    expect(new Set(body.entries.map((e) => e.id)).size).toBe(body.entries.length);
  });

  it('de un turno con pagos en varios meses va solo el de ese mes, y solo los aprobados', async () => {
    const payments = [
      { kind: 'sena', amount: 20000, at: art('10-31 23:59') },
      { kind: 'maquina', amount: 9000, at: nov('15') },
      { kind: 'maquina', amount: 7000, at: nov('16') },
      { kind: 'saldo', amount: 20000, at: art('12-01 00:00') },
    ];
    const r = await turn('laura', '2026-12-17', payments);
    // Uno de un turno que se sacó por error: ese estado se escribe directo, por si la lista todavía no lo tiene.
    await Reservation.collection.updateOne({ _id: r._id }, { $set: { 'payments.1.status': 'anulado' } });
    // Y otro turno que tiene pagos antes y después de noviembre, pero ninguno en noviembre.
    await turn('martin', '2026-12-18', [payments[0], payments[3]]);
    expect(linesOf(ok(await monthOf('2026-11')))).toEqual(['11-16 + maquina mp 7000 Laura Gómez 12-17']);
    expect(ok(await monthOf('2026-10'))).toMatchObject({ in: 40000, entries: [{}, {}] });
    expect(ok(await monthOf('2026-12'))).toMatchObject({ in: 40000, entries: [{}, {}] });
    expect(ok(await monthOf('2026-09'))).toEqual({ month: '2026-09', in: 0, out: 0, entries: [] });
  });

  it('si la persona o el turno ya no están, el renglón sigue', async () => {
    const r = await turn('martin', '2026-12-17', [{ mpPaymentId: '7001', at: nov('20') }]);
    const refund = (over) => ({
      tenant: users.martin._id,
      reservation: r._id,
      amount: 5000,
      reason: 'cancelacion',
      method: 'manual',
      status: 'hecha',
      doneAt: nov('21'),
      idempotencyKey: 'x',
      ...over,
    });
    await Refund.create([
      refund(),
      refund({ reservation: users.laura._id, doneAt: nov('22') }), // un turno que no existe
    ]);
    await User.deleteOne({ _id: users.martin._id });
    const body = ok(await monthOf('2026-11'));
    expect(linesOf(body)).toEqual([
      '11-22 - cancelacion efectivo 5000 nadie ',
      '11-21 - cancelacion efectivo 5000 nadie 12-17',
      '11-20 + total mp 40000 nadie 12-17',
    ]);
    expect(body).toMatchObject({ in: 40000, out: 10000 });
    expect(body.entries[0]).toMatchObject({ tenant: null, turns: [] });
  });
});

it('lo ve solo la administradora, y pide un mes bien escrito', async () => {
  expect((await monthOf('2026-11', who.laura)).status).toBe(403);
  expect((await monthOf('2026-11', request(ctx.app))).status).toBe(401);
  for (const month of ['', '2026-13', '2026-00', '2026-1', '2026-11-01', '1999-11', 'noviembre']) {
    const res = await monthOf(month);
    expect(res.status, month).toBe(400);
    expect(res.body.error.message).toBe('El mes tiene que tener el formato AAAA-MM.');
  }
  expect((await who.yanina.get('/api/payments/history')).body.error.message).toBe('Falta el mes.');
  expect(ok(await monthOf('2099-12'))).toEqual({ month: '2099-12', in: 0, out: 0, entries: [] });
});
