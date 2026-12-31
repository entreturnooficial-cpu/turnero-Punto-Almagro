import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Checkout, Machine, Refund, Reservation, Settings } from '../src/DAO/mongo/models/index.js';
import { quote } from '../src/utils/agenda.util.js';
import { minRental, rentalPrice } from '../src/utils/machine.util.js';
import { renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';

/*
 * Máquinas alquiladas por horas dentro de un turno. "Hoy" es el miércoles 25/11/2026 a las 10:00; el box sale
 * $ 10.000 la hora y la depiladora láser $ 5.000.
 */
const at = (hour) => hour * 60;
const FAR = '2026-12-10'; // jueves, con más de 7 días de anticipación
const NEAR = '2026-11-28'; // sábado, con menos
const LASER = 'Depiladora láser';

/** Mercado Pago de mentira: guarda los links pedidos y las devoluciones hechas. */
function fakeMercadoPago() {
  const mp = { links: [], refunds: [], down: false };
  mp.createPreference = async (body) => {
    if (mp.down) throw new Error('Mercado Pago no responde');
    mp.links.push(body);
    return { id: `pref-${mp.links.length}`, init_point: 'https://mp.test/pagar' };
  };
  mp.getPayment = async () => null;
  mp.searchPayments = async () => [];
  mp.refundPayment = async (paymentId, amount) => {
    mp.refunds.push({ paymentId: String(paymentId), amount });
    return { id: `dev-${mp.refunds.length}` };
  };
  return mp;
}

let ctx, mp, b2, b3, laura, martin, yanina, laser, lastPayment;

beforeEach(async () => {
  mp = fakeMercadoPago();
  ctx = makeApp({}, { mp });
  const { boxes } = await seed();
  [b2, b3] = [String(boxes[1]._id), String(boxes[2]._id)];
  laura = await loginAs(ctx.app, 'laura');
  martin = await loginAs(ctx.app, 'martin');
  yanina = await loginAs(ctx.app, 'yanina');
  laser = String((await Machine.findOne({ name: LASER }))._id);
  lastPayment = 7000;
});

/** Mercado Pago avisa que se aprobó el pago de un cobro. Devuelve el número de pago. */
async function pay(checkout) {
  const id = String(++lastPayment);
  await ctx.services.paymentsService.applyPayment({
    id,
    status: 'approved',
    transaction_amount: checkout.amount,
    currency_id: 'ARS',
    external_reference: checkout.id,
  });
  return id;
}

const book = (who, over = {}) =>
  who.post('/api/bookings').send({
    boxId: b2,
    dates: [FAR],
    start: at(8),
    end: at(12),
    payType: 'total',
    acceptTerms: true,
    termsVersion: 1,
    ...over,
  });

/** Un turno ya pagado (de 8 a 12, si no se dice otra cosa). Devuelve su id. */
async function paidTurn(who, over) {
  const { status, body } = await book(who, over);
  expect(status, JSON.stringify(body)).toBe(201);
  await pay(body.checkout);
  return body.reservations[0].id;
}

const rent = (who, turn, from, to) =>
  who.post(`/api/bookings/${turn}/machines`).send({ machineId: laser, start: at(from), end: at(to) });
/** Alquila y paga. Devuelve el número de pago. */
const rentAndPay = async (who, turn, from, to) => pay((await rent(who, turn, from, to)).body.checkout);
const hoursOf = async (who, turn) => (await who.get(`/api/bookings/${turn}/machines/${laser}/hours`)).body;
const remove = (who, turn, from) =>
  who.post(`/api/bookings/${turn}/machines/${laser}/remove`).send({ start: at(from) });
const saved = (turn) => Reservation.findById(turn).lean();
const minutesLater = (n) => new Date(FIXED_NOW.getTime() + n * 60_000);
const errorOf = async (request) => (await request).body.error.message;

describe('cuentas', () => {
  it('la que va todo el turno se cobra por sus horas; la alquilada, lo que se pagó por ella', () => {
    const price = (machines) =>
      quote({ pricePerHour: 10000, depositPct: 50 }, at(8), at(12), { machines }).total;
    expect(price([])).toBe(40000);
    expect(price([{ pricePerHour: 5000 }])).toBe(60000);
    expect(price([{ pricePerHour: 5000, start: at(10), end: at(12), amount: 10000 }])).toBe(50000);
    expect(rentalPrice({ start: at(8), end: at(8) + 30 }, 5000)).toBe(2500);
  });

  it('el mínimo nunca es más largo que el turno', () => {
    expect(minRental({ machineMinHours: 2 }, { start: at(8), end: at(12) })).toBe(120);
    expect(minRental({ machineMinHours: 3 }, { start: at(8), end: at(10) })).toBe(120);
  });
});

describe('alquilar', () => {
  it('se pagan solo esas horas y la máquina queda en el turno', async () => {
    const turn = await paidTurn(laura);
    expect(await hoursOf(laura, turn)).toEqual({
      machine: { id: laser, name: LASER, pricePerHour: 5000 },
      start: at(8),
      end: at(12),
      busy: [],
      mine: [],
      minMinutes: 60,
      removable: true,
    });

    const res = await rent(laura, turn, 10, 12);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.checkout).toMatchObject({ amount: 10000, url: 'https://mp.test/pagar' });
    // El link dice qué se paga, y vence cuando la máquina se deja de guardar.
    const link = mp.links.at(-1);
    expect(link.items[0].title).toBe(`${LASER} · Jue 10/12 · 10:00 a 12:00`);
    expect(link.expiration_date_to).toBe(minutesLater(15).toISOString());
    expect(await saved(turn)).toMatchObject({ total: 40000, paid: 40000, machines: [] }); // todavía no pagó

    ctx.mailer.sent.length = 0;
    const paymentId = await pay(res.body.checkout);
    const r = await saved(turn);
    expect(r).toMatchObject({ status: 'confirmada', total: 50000, paid: 50000 });
    expect(r.machines).toHaveLength(1);
    expect(r.machines[0]).toMatchObject({ name: LASER, start: at(10), end: at(12), amount: 10000 });
    expect(r.payments.at(-1)).toMatchObject({ kind: 'maquina', amount: 10000, mpPaymentId: paymentId });
    expect((await hoursOf(laura, turn)).mine).toEqual([{ start: at(10), end: at(12) }]);

    const [mail] = ctx.mailer.to('laura@demo.com');
    expect(mail.subject).toBe('Equipo alquilado · Jue 10/12');
    expect(mail.text).toContain(`${LASER} de 10:00 a 12:00`);
    expect(ctx.mailer.to('yanina@demo.com')[0].subject).toBe('Equipo alquilado: Laura Gómez');
    // Yanina ve en la agenda a qué hora va la máquina a ese box.
    const agenda = JSON.stringify((await yanina.get(`/api/agenda?from=${FAR}&to=${FAR}`)).body);
    expect(agenda).toContain(JSON.stringify({ name: LASER, start: at(10), end: at(12) }));
  });

  it('dos profesionales la usan la misma mañana a distinta hora', async () => {
    const mine = await paidTurn(laura);
    const his = await paidTurn(martin, { boxId: b3 });
    const { checkout } = (await rent(laura, mine, 8, 10)).body;
    // Mientras Laura paga ya está tomada. A Martín se le dice cuándo, no quién la tiene.
    const seen = await hoursOf(martin, his);
    expect(seen.busy).toEqual([{ start: at(8), end: at(10) }]);
    expect(JSON.stringify(seen)).not.toContain('Laura');
    const clash = await rent(martin, his, 9, 11);
    expect(clash.status).toBe(409);
    expect(clash.body.error.message).toBe(
      `El equipo «${LASER}» ya está reservado el Jueves 10 de diciembre en ese horario.`,
    );
    await rentAndPay(martin, his, 10, 12);
    await pay(checkout);
    expect([(await saved(mine)).total, (await saved(his)).total]).toEqual([50000, 50000]);
  });

  it('si el consultorio dice que no se mueve de consultorio, queda tomada todo el turno', async () => {
    const mine = await paidTurn(laura);
    const his = await paidTurn(martin, { boxId: b3 });
    const evening = await paidTurn(martin, { boxId: b3, start: at(16), end: at(20) });
    expect((await yanina.patch('/api/settings').send({ machinesMove: false })).status).toBe(200);
    await rentAndPay(laura, mine, 8, 10);

    expect((await hoursOf(martin, his)).busy).toEqual([{ start: at(8), end: at(12) }]);
    expect((await rent(martin, his, 10, 12)).status).toBe(409);
    expect((await rent(laura, mine, 10, 11)).status).toBe(201); // más horas del mismo turno, sí
    expect((await rent(martin, evening, 16, 17)).status).toBe(201);
  });

  it('si dos la piden a la vez, la consigue una sola', async () => {
    const [mine, his] = [await paidTurn(laura), await paidTurn(martin, { boxId: b3 })];
    const both = await Promise.all([rent(laura, mine, 10, 12), rent(martin, his, 10, 12)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('para sumarla al reservar tiene que estar libre todo el turno', async () => {
    await rentAndPay(laura, await paidTurn(laura), 10, 12);
    const isFree = async (from, to) => {
      const query = `date=${FAR}&start=${at(from)}&end=${at(to)}`;
      const { machines } = (await martin.get(`/api/catalog/machines/availability?${query}`)).body;
      return machines.find((m) => m.id === laser).available;
    };
    expect(await isFree(8, 12)).toBe(false);
    expect(await isFree(12, 16)).toBe(true);
    expect((await book(martin, { boxId: b3, machineIds: [laser] })).status).toBe(409);
  });

  it('solo en un turno propio y confirmado, con horas que entren y el mínimo del consultorio', async () => {
    const turn = await paidTurn(laura);
    expect((await rent(martin, turn, 10, 12)).status).toBe(403);
    expect((await rent(yanina, turn, 10, 12)).status).toBe(403);
    expect((await rent(laura, turn, 11, 10)).status).toBe(400);
    for (const [from, to] of [
      [7, 9],
      [11, 13],
    ])
      expect(await errorOf(rent(laura, turn, from, to))).toBe('Elegí horas que estén dentro de tu turno.');

    await yanina.patch('/api/settings').send({ machineMinHours: 2 });
    expect((await hoursOf(laura, turn)).minMinutes).toBe(120);
    expect(await errorOf(rent(laura, turn, 10, 11))).toBe('Los equipos se alquilan por 2 horas como mínimo.');
    expect((await rent(laura, turn, 10, 12)).status).toBe(201);

    const change = (patch) => yanina.patch(`/api/catalog/machines/${laser}`).send(patch);
    await change({ active: false });
    expect(await errorOf(rent(laura, turn, 10, 12))).toBe('Ese equipo ya no está para alquilar.');
    await change({ active: true });

    await Reservation.updateOne({ _id: turn }, { status: 'pendiente_pago', holdUntil: minutesLater(15) });
    expect(await errorOf(rent(laura, turn, 10, 12))).toBe(
      'Para alquilar un equipo, el turno tiene que estar confirmado.',
    );
  });

  it('durante el turno se alquila para más tarde, no para una hora que ya pasó', async () => {
    const turn = await paidTurn(laura, { dates: [NEAR] });
    ctx.setNow(new Date(`${NEAR}T12:20:00Z`)); // las 9:20
    expect(await hoursOf(laura, turn)).toMatchObject({ passed: at(9) + 20, removable: false });
    expect(await errorOf(rent(laura, turn, 9, 10))).toBe('Esa hora ya pasó. Elegí otra.');
    expect((await rent(laura, turn, 10, 11)).status).toBe(201);
    ctx.setNow(new Date(`${NEAR}T15:30:00Z`)); // las 12:30: el turno terminó
    expect(await errorOf(rent(laura, turn, 11, 12))).toBe('Ese turno ya pasó.');
  });

  it('en un turno señado no cambia la seña ni el saldo, y no cuenta para el tope de la seña', async () => {
    const turn = await paidTurn(laura, { payType: 'sena' });
    await rentAndPay(laura, turn, 8, 12); // $ 20.000
    const { reservation } = (await laura.get(`/api/bookings/${turn}`)).body;
    expect(reservation).toMatchObject({ total: 60000, paid: 40000, deposit: 20000, balance: 20000 });

    // Lo que debe sin la máquina, más un turno de $ 40.000: entra justo en el tope.
    const owing = await Reservation.find({
      tenant: (await saved(turn)).tenant,
      status: 'confirmada',
      $expr: { $lt: ['$paid', '$total'] },
    });
    const owed = owing.reduce((sum, r) => sum + r.total, 0) - 20000;
    await yanina.patch('/api/settings').send({ depositCap: owed + 40000 });
    const res = await book(laura, { dates: ['2026-12-11'], payType: 'sena' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  });

  it('si Mercado Pago no responde, lo dice y no la deja tomada', async () => {
    const [mine, his] = [await paidTurn(laura), await paidTurn(martin, { boxId: b3 })];
    mp.down = true;
    const res = await rent(laura, mine, 10, 12);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('No pudimos abrir Mercado Pago. Probá de nuevo en un rato.');
    mp.down = false;
    expect((await rent(martin, his, 10, 12)).status).toBe(201);
  });
});

describe('pagos que llegan tarde o de más', () => {
  let mine, his;
  beforeEach(async () => {
    mine = await paidTurn(laura);
    his = await paidTurn(martin, { boxId: b3 });
  });

  it('vencido el plazo se libera, y el pago tardío vale solo si sigue libre', async () => {
    const { checkout } = (await rent(laura, mine, 10, 12)).body;
    ctx.setNow(minutesLater(16));
    expect((await hoursOf(martin, his)).busy).toEqual([]);
    await pay(checkout);
    expect((await saved(mine)).total).toBe(50000);
  });

  it('si mientras tanto la tomó otra, se devuelve entero y el turno queda como estaba', async () => {
    const { checkout } = (await rent(laura, mine, 10, 12)).body;
    ctx.setNow(minutesLater(16));
    await rentAndPay(martin, his, 11, 12);
    ctx.mailer.sent.length = 0;
    const paymentId = await pay(checkout);

    expect(await saved(mine)).toMatchObject({ total: 40000, paid: 40000, machines: [] });
    expect((await Checkout.findById(checkout.id)).status).toBe('sin_maquina');
    expect(mp.refunds).toEqual([{ paymentId, amount: 10000 }]);
    expect(ctx.mailer.to('laura@demo.com')[0].subject).toBe('Te devolvemos $10.000');
    expect(ctx.mailer.to('yanina@demo.com')[0].subject).toBe('Devolver pago de un equipo: Laura Gómez');
  });

  it('si elige otras horas antes de pagar, suelta las primeras; si paga las dos, vuelve la segunda', async () => {
    const first = (await rent(laura, mine, 8, 10)).body.checkout;
    const second = (await rent(laura, mine, 9, 11)).body.checkout;
    expect((await hoursOf(martin, his)).busy).toEqual([{ start: at(9), end: at(11) }]);
    await pay(second);
    const extra = await pay(first); // el link viejo pisa las horas que ya pagó
    expect((await saved(mine)).machines).toHaveLength(1);
    expect(mp.refunds).toEqual([{ paymentId: extra, amount: 10000 }]);
  });

  it('si el mismo link se paga dos veces, se suma una sola y se devuelve el otro pago', async () => {
    const { checkout } = (await rent(laura, mine, 10, 12)).body;
    await pay(checkout);
    const extra = await pay(checkout);
    expect(await saved(mine)).toMatchObject({ total: 50000, paid: 50000 });
    expect(mp.refunds).toEqual([{ paymentId: extra, amount: 10000 }]);
  });

  it('si canceló el turno mientras pagaba, se devuelve', async () => {
    const { checkout } = (await rent(laura, mine, 10, 12)).body;
    await laura.post(`/api/bookings/${mine}/cancel`);
    mp.refunds.length = 0;
    const paymentId = await pay(checkout);
    expect(mp.refunds).toEqual([{ paymentId, amount: 10000 }]);
  });
});

describe('la máquina sigue al turno', () => {
  let turn;
  beforeEach(async () => {
    turn = await paidTurn(laura);
    await rentAndPay(laura, turn, 10, 12);
  });
  const move = (who, id, to) =>
    who
      .post(`/api/bookings/${id}/reschedule`)
      .send({ boxId: b2, date: '2026-12-11', start: at(8), end: at(12), ...to });

  it('al cambiar de horario se corre con él', async () => {
    const res = await move(laura, turn, { start: at(16), end: at(20) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = await saved(turn);
    expect(r).toMatchObject({ date: '2026-12-11', start: at(16), total: 50000, paid: 50000 });
    expect(r.machines[0]).toMatchObject({ start: at(18), end: at(20), amount: 10000 });
  });

  it('no se cambia a un horario en el que otra ya la tiene', async () => {
    await rentAndPay(martin, await paidTurn(martin, { boxId: b3, dates: ['2026-12-11'] }), 11, 12);
    expect((await move(laura, turn)).status).toBe(409);
    expect((await move(laura, turn, { start: at(12), end: at(16) })).status).toBe(200);
  });

  it('un turno de antes, sin lista de máquinas, se cambia igual', async () => {
    const old = await paidTurn(martin, { boxId: b3 });
    await Reservation.collection.updateOne({ _id: (await saved(old))._id }, { $unset: { machines: '' } });
    expect((await move(martin, old, { boxId: b3 })).status).toBe(200);
  });

  it('al pasarlo a un consultorio más barato cuenta solo sus horas', async () => {
    await yanina.patch(`/api/boxes/${b3}`).send({ pricePerHour: 8000 });
    const { prices } = (await yanina.get(`/api/bookings/${turn}/box-prices`)).body;
    expect(prices[b3]).toBe(42000); // 4 h de box a $ 8.000 y $ 10.000 de la máquina
    const res = await move(yanina, turn, { boxId: b3, date: FAR, newTotal: 42000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await saved(turn)).toMatchObject({ total: 42000, paid: 42000 });
  });

  it('si la pasaron de consultorio, alquila y vuelve al suyo, lo que pagó por la máquina sigue contando', async () => {
    const other = await paidTurn(laura, { dates: ['2026-12-14'] });
    await yanina.patch(`/api/boxes/${b3}`).send({ pricePerHour: 8000 });
    await move(yanina, other, { boxId: b3, date: '2026-12-14', newTotal: 32000 });
    await rentAndPay(laura, other, 8, 9);
    expect((await saved(other)).total).toBe(37000);
    const back = await move(laura, other, { date: '2026-12-15' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await saved(other)).total).toBe(45000); // su turno de $ 40.000 y la hora de máquina
  });

  it('al cancelar el turno con anticipación vuelve también lo de la máquina', async () => {
    const res = await laura.post(`/api/bookings/${turn}/cancel`);
    expect(res.body.refund.amount).toBe(50000);
    expect(mp.refunds.reduce((sum, x) => sum + x.amount, 0)).toBe(50000);
  });

  it('el recordatorio del día anterior dice a qué hora la tiene', async () => {
    ctx.mailer.sent.length = 0;
    ctx.setNow(new Date('2026-12-09T13:00:00Z'));
    await ctx.services.jobsService.sendReminders();
    expect(ctx.mailer.to('laura@demo.com')[0].text).toContain(`Con ${LASER} de 10:00 a 12:00.`);
  });

  it('en la factura va en su renglón, con sus horas', async () => {
    ctx.setNow(new Date('2026-12-20T13:00:00Z'));
    const { rows } = (await yanina.get(`/api/invoices?from=${FAR}&to=${FAR}`)).body;
    const row = rows.find((x) => x.tenant.name === 'Laura Gómez');
    expect(row).toMatchObject({ hours: 4, amount: 50000 });
    expect(row.items).toEqual([
      expect.objectContaining({
        hours: 4,
        machines: [],
        amount: 50000,
        rentals: [{ name: LASER, start: at(10), end: at(12), hours: 2, amount: 10000 }],
      }),
    ]);

    const textOf = async (items) => {
      const invoice = {
        period: '2026-12',
        from: FAR,
        to: FAR,
        env: 'prueba',
        amount: 50000,
        hours: 4,
        items,
        comprobante: { docTipo: 99, docNro: 0, condicionIva: 5 },
        number: 1,
        pointOfSale: 4,
        cae: '1',
        caeDue: '2026-12-30',
      };
      const pdf = await renderInvoicesPdf([{ invoice, tenant: { name: 'Laura Gómez' }, billing: {} }], {
        compress: false,
      });
      return [...pdf.toString('latin1').matchAll(/<([0-9a-f]+)>/gi)]
        .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
        .join('');
    };
    const text = await textOf(row.items);
    expect(text).toContain('10/12/2026, 8 a 12');
    expect(text).toContain('10/12/2026, 10 a 12');
    expect(text).toContain('40.000,00'); // el box, sin la máquina
    expect(text).toContain('10.000,00');
    // Con muchos turnos se agrupa por espacio y por máquina.
    const grouped = await textOf(Array.from({ length: 15 }, () => row.items[0]));
    expect(grouped).toContain('600.000,00');
    expect(grouped).toContain('150.000,00');
  });
});

describe('quitarla sin cancelar el turno', () => {
  const preview = async (who, turn) =>
    (await who.get(`/api/bookings/${turn}/machines/${laser}/refund-preview?start=${at(10)}`)).body;

  it('con anticipación vuelve entera, por el pago de esa máquina, y queda libre', async () => {
    const turn = await paidTurn(laura);
    const paymentId = await rentAndPay(laura, turn, 10, 12);
    await rentAndPay(laura, turn, 8, 10); // otra, pagada después y por el mismo monto
    expect(await preview(laura, turn)).toMatchObject({ allowed: true, amount: 10000 });
    ctx.mailer.sent.length = 0;

    const res = await remove(laura, turn, 10);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = await saved(turn);
    expect(r).toMatchObject({ status: 'confirmada', total: 50000, paid: 50000 });
    expect(r.machines.map((m) => m.start)).toEqual([at(8)]);
    expect(mp.refunds).toEqual([{ paymentId, amount: 10000 }]);
    expect((await Refund.findOne({ reservation: turn })).reason).toBe('maquina');
    expect(ctx.mailer.to('laura@demo.com')[0].text).toContain('El turno sigue en pie.');
    expect(ctx.mailer.to('yanina@demo.com')[0].subject).toBe('Quitó un equipo: Laura Gómez');

    expect((await remove(laura, turn, 10)).status).toBe(404); // repetirlo no devuelve dos veces
    expect(mp.refunds).toHaveLength(1);
    expect((await rent(martin, await paidTurn(martin, { boxId: b3 }), 10, 12)).status).toBe(201);
  });

  it('dos pedidos a la vez la quitan una sola vez', async () => {
    const turn = await paidTurn(laura);
    await rentAndPay(laura, turn, 10, 12);
    const both = await Promise.all([remove(laura, turn, 10), remove(laura, turn, 10)]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    expect(mp.refunds).toHaveLength(1);
    expect((await saved(turn)).total).toBe(40000);
  });

  it('quitarla y cancelar el turno a la vez no devuelve de más', async () => {
    const turn = await paidTurn(laura);
    await rentAndPay(laura, turn, 10, 12);
    await Promise.all([remove(laura, turn, 10), laura.post(`/api/bookings/${turn}/cancel`)]);
    const r = await saved(turn);
    const kept = r.status === 'cancelada' ? 0 : r.paid;
    expect(mp.refunds.reduce((sum, x) => sum + x.amount, 0) + kept).toBe(50000);
  });

  it('con menos anticipación ella no puede, la administración sí', async () => {
    const turn = await paidTurn(laura, { dates: [NEAR] });
    await rentAndPay(laura, turn, 10, 12);
    expect(await preview(laura, turn)).toMatchObject({ allowed: false, amount: 0 });
    const late = await remove(laura, turn, 10);
    expect(late.status).toBe(400);
    expect(late.body.error.message).toContain('Faltan menos de 7 días para el turno');
    expect((await remove(martin, turn, 10)).status).toBe(403);

    expect((await remove(yanina, turn, 10)).status).toBe(200);
    expect(mp.refunds).toHaveLength(1);
    expect(await saved(turn)).toMatchObject({ total: 40000, paid: 40000, machines: [] });
  });

  it('la que se sumó al reservar va con el turno: no se quita suelta', async () => {
    const turn = await paidTurn(laura, { machineIds: [laser] });
    expect((await saved(turn)).total).toBe(60000);
    expect((await remove(laura, turn, 8)).status).toBe(404);
  });
});

it('una base de antes toma los ajustes nuevos con su valor inicial', async () => {
  await Settings.collection.updateMany({}, { $unset: { machineMinHours: '', machinesMove: '' } });
  const { settings } = (await laura.get('/api/settings')).body;
  expect(settings).toMatchObject({ machineMinHours: 1, machinesMove: true });
  expect((await yanina.patch('/api/settings').send({ machineMinHours: 0 })).status).toBe(400);
});
