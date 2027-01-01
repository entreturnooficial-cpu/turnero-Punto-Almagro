import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Machine, Refund, Reservation } from '../src/DAO/mongo/models/index.js';

/*
 * Al pasar un turno a un consultorio de otro precio, la seña cambia con él: lo que se retiene al cancelar es el 50 % de lo
 * que sale ahora. Si vuelve al que había elegido la profesional, vuelve todo a como estaba.
 * El turno es en el box 1, a $ 25.000 la hora ($ 100.000, seña de $ 50.000); el box 2 sale $ 15.000 ($ 60.000).
 */
const H = (h) => h * 60;
const DAY = '2026-12-10'; // jueves, con más de 7 días de anticipación

let ctx, b1, b2, laura, yanina;
beforeEach(async () => {
  ctx = makeApp();
  const { boxes } = await seed();
  [b1, b2] = boxes.map((b) => String(b._id));
  laura = await loginAs(ctx.app, 'laura');
  yanina = await loginAs(ctx.app, 'yanina');
  await yanina.patch(`/api/boxes/${b1}`).send({ pricePerHour: 25000 });
  await yanina.patch(`/api/boxes/${b2}`).send({ pricePerHour: 15000 });
  await yanina.patch('/api/settings').send({ depositNonRefundable: true });
});

const saved = (id) => Reservation.findById(id).lean();
const move = (who, id, boxId, over = {}) =>
  who.post(`/api/bookings/${id}/reschedule`).send({ boxId, date: DAY, start: H(8), end: H(12), ...over });
const refundIfCancels = async (id) => (await laura.get(`/api/bookings/${id}/refund-preview`)).body.amount;

/** Un turno que pagó por Mercado Pago (simulado) o que cargó la administradora, cobrado en efectivo. */
async function turnBy(how, { boxId = b1, pay = 'total', ...over } = {}) {
  const slot = { boxId, start: H(8), end: H(12) };
  if (how === 'efectivo') {
    const tenantId = (await laura.get('/api/auth/session')).body.user.id;
    const body = { ...slot, tenantId, date: DAY, charge: pay, ...over };
    return (await yanina.post('/api/bookings/admin').send(body)).body.reservation.id;
  }
  const body = { ...slot, dates: [DAY], payType: pay, acceptTerms: true, termsVersion: 1, ...over };
  const booked = (await laura.post('/api/bookings').send(body)).body;
  await laura.post(`/api/payments/simulated/${booked.checkout.id}`).send({ approve: true });
  return booked.reservations[0].id;
}

describe('la seña cambia con el precio del turno', () => {
  it('a uno más barato: se le retiene la mitad de lo que sale ahora, haya pagado todo o solo la seña', async () => {
    const whole = await turnBy('mp');
    expect(await refundIfCancels(whole)).toBe(50000);
    await move(yanina, whole, b2, { newTotal: 60000, requested: true });
    expect(await saved(whole)).toMatchObject({ total: 60000, paid: 60000, deposit: 30000 });
    expect(await refundIfCancels(whole)).toBe(30000); // como uno igual reservado ahí de entrada

    const half = await turnBy('mp', { pay: 'sena', start: H(12), end: H(16) });
    await move(yanina, half, b2, { start: H(12), end: H(16), newTotal: 60000, requested: true });
    expect(await saved(half)).toMatchObject({ total: 60000, paid: 50000, deposit: 30000 });
    expect(await refundIfCancels(half)).toBe(20000);
  });

  it('a uno más caro porque lo pidió ella, sube; si no se le cobra de más, queda la que tenía', async () => {
    const asked = await turnBy('mp', { boxId: b2 });
    await move(yanina, asked, b1, { newTotal: 100000, requested: true });
    expect(await saved(asked)).toMatchObject({ total: 100000, paid: 60000, deposit: 50000 });
    expect(await refundIfCancels(asked)).toBe(10000);

    const problem = await turnBy('mp', { boxId: b2, start: H(12), end: H(16) });
    await move(yanina, problem, b1, { start: H(12), end: H(16), requested: false });
    expect(await saved(problem)).toMatchObject({ total: 60000, deposit: 30000 });
  });

  it('un equipo alquilado por horas no lleva seña: no cuenta en la proporción', async () => {
    const laser = await Machine.findOne({ name: 'Depiladora láser' });
    const id = await turnBy('mp');
    const rental = { machineId: String(laser._id), start: H(8), end: H(10) };
    const { checkout } = (await laura.post(`/api/bookings/${id}/machines`).send(rental)).body;
    await laura.post(`/api/payments/simulated/${checkout.id}`).send({ approve: true });
    await move(yanina, id, b2, { newTotal: 70000, requested: true });
    expect(await saved(id)).toMatchObject({ total: 70000, paid: 70000, deposit: 30000 });
  });

  it('un turno de antes, sin la seña guardada, se mueve igual y sigue usando el porcentaje de los ajustes', async () => {
    const id = await turnBy('mp');
    await Reservation.updateOne({ _id: id }, { $unset: { deposit: 1 } });
    await move(yanina, id, b2, { newTotal: 60000, requested: true });
    expect((await saved(id)).deposit).toBeUndefined();
    expect(await refundIfCancels(id)).toBe(30000);
  });
});

describe('si vuelve al consultorio que había elegido ella', () => {
  const before = { total: 100000, paid: 100000, deposit: 50000, pricePerHour: 25000 };
  const lastMail = () => ctx.mailer.to('laura@demo.com').at(-1);

  it('la que no le servía el cambio recupera el precio y la seña', async () => {
    const id = await turnBy('efectivo');
    await move(yanina, id, b2, { newTotal: 60000, requested: false });
    expect(await saved(id)).toMatchObject({ total: 60000, paid: 60000, deposit: 30000 });
    await move(laura, id, b1, { date: '2026-12-11' });
    expect(await saved(id)).toMatchObject({ ...before, boxChange: { status: 'cambiado' } });
    expect(await Refund.countDocuments()).toBe(0);
  });

  it('si la devuelve la administradora antes de que responda, también, y no queda nada por devolver ni por confirmar', async () => {
    const id = await turnBy('efectivo');
    await move(yanina, id, b2, { newTotal: 60000, requested: false });
    expect(await Refund.countDocuments({ status: 'pendiente', amount: 40000 })).toBe(1);
    // Aunque ahora ese consultorio salga otra cosa, vuelve a lo que le salía.
    await yanina.patch(`/api/boxes/${b1}`).send({ pricePerHour: 30000 });
    const { prices } = (await yanina.get(`/api/bookings/${id}/box-prices`)).body;
    expect(prices[b1]).toBe(100000);

    expect((await move(yanina, id, b1, { newTotal: 120000 })).status).toBe(409);
    const back = await move(yanina, id, b1, { newTotal: 100000 });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.reservation).toMatchObject({ ...before, balance: 0, needsAnswer: false });
    expect(back.body.reservation.boxChange).toBeUndefined();
    expect(await Refund.countDocuments()).toBe(0);
    expect(lastMail().subject).toMatch(/^Cambió tu turno · /);
    expect(lastMail().text).toMatch(/ya no hace falta devolverte los \$40\.000/);
  });

  it('la página de antes, que no manda el precio, no le hace perder plata a la administradora', async () => {
    for (const requested of [true, false]) {
      await Reservation.deleteMany({});
      const id = await turnBy('efectivo');
      await move(yanina, id, b2, { newTotal: 60000, requested: false });
      const sent = requested ? { newTotal: 100000, requested } : { requested };
      expect((await move(yanina, id, b1, sent)).status).toBe(200);
      expect(await saved(id)).toMatchObject(before);
      expect(await Refund.countDocuments()).toBe(0);
    }
  });

  it('a otro día: recupera el precio, y si fue por un problema se le vuelve a preguntar', async () => {
    const id = await turnBy('efectivo');
    await move(yanina, id, b2, { newTotal: 60000, requested: false });
    const other = { date: '2026-12-11', newTotal: 100000 };
    const res = await move(yanina, id, b1, { ...other, requested: false });
    expect(res.body.reservation).toMatchObject({ ...before, needsAnswer: true });
    // Y de ahí, otra vez al más barato: baja y se devuelve de nuevo la diferencia, una sola.
    await move(yanina, id, b2, { newTotal: 60000, requested: false });
    expect(await saved(id)).toMatchObject({ total: 60000, paid: 60000, deposit: 30000 });
    expect((await Refund.find()).map((x) => x.amount)).toEqual([40000]);
  });

  it('lo que ya se devolvió por Mercado Pago queda como saldo', async () => {
    const id = await turnBy('mp');
    await move(yanina, id, b2, { newTotal: 60000, requested: false });
    expect(await Refund.countDocuments({ status: 'hecha', amount: 40000 })).toBe(1);
    const res = await move(yanina, id, b1, { newTotal: 100000 });
    expect(res.body.reservation).toMatchObject({
      total: 100000,
      paid: 60000,
      balance: 40000,
      deposit: 50000,
    });
    expect(lastMail().text).toMatch(/quedan \$40\.000 por pagar/);
  });

  it('si ya había dicho que le servía, es un cambio como cualquiera: no se le cobra de más', async () => {
    const id = await turnBy('efectivo');
    const moved = await move(yanina, id, b2, { newTotal: 60000, requested: false });
    const { at } = moved.body.reservation.boxChange;
    await laura.post(`/api/bookings/${id}/box-change/confirm`).send({ at });
    await move(yanina, id, b1, { requested: false });
    expect(await saved(id)).toMatchObject({
      total: 60000,
      deposit: 30000,
      boxChange: { status: 'pendiente' },
    });
  });
});
