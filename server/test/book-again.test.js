import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Checkout, Machine, Reservation, Settings } from '../src/DAO/mongo/models/index.js';

/*
 * Lo que puede pasar al confirmar una reserva: se pierde la respuesta y la pide otra vez, otra le ganó el turno, cambió algo
 * mientras elegía, o no pudo pagar las anteriores. "Hoy" es el miércoles 25/11/2026 a las 10:00.
 */
const at = (hour) => hour * 60;
const after = (minutes) => new Date(FIXED_NOW.getTime() + minutes * 60_000);
const DAY = '2026-12-10';
const MONDAYS = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'];

let ctx, mp, b2, laura, martin, yanina, lauraId;

beforeEach(async () => {
  mp = {
    down: false,
    async createPreference() {
      if (mp.down) throw new Error('Mercado Pago no respondió');
      return { id: 'pref-1', init_point: 'https://mp.test/pagar' };
    },
    searchPayments: async () => [],
  };
  ctx = makeApp({}, { mp });
  const { boxes, users } = await seed();
  b2 = String(boxes[1]._id);
  lauraId = users.laura._id;
  await Reservation.deleteMany({ tenant: lauraId }); // sin lo que debe en los datos de ejemplo
  laura = await loginAs(ctx.app, 'laura');
  martin = await loginAs(ctx.app, 'martin');
  yanina = await loginAs(ctx.app, 'yanina');
});

const book = (who, over = {}) =>
  who.post('/api/bookings').send({
    boxId: b2,
    dates: [DAY],
    start: at(8),
    end: at(12),
    payType: 'total',
    acceptTerms: true,
    termsVersion: 1,
    ...over,
  });
const errorOf = async (pending) => (await pending).body.error;
const settings = (patch) => Settings.updateOne({ key: 'main' }, { $set: patch });
const machine = async (name) => String((await Machine.findOne({ name }))._id);

describe('si la respuesta se perdió y la pide de nuevo', () => {
  it('sigue con la que ya quedó guardada: el mismo turno, el mismo plazo y un link para pagarlo', async () => {
    const first = await book(laura, { total: 40000 });
    ctx.setNow(after(3));
    const again = await book(laura, { total: 40000 });
    expect(again.status).toBe(201);
    const [was, is] = [first.body.reservations[0], again.body.reservations[0]];
    expect(is).toMatchObject({ id: was.id, holdUntil: was.holdUntil, box: { name: 'Box 2' } });
    expect(again.body).toMatchObject({ amountDue: 40000, checkout: { amount: 40000 } });
    expect(await Reservation.countDocuments({ tenant: lauraId })).toBe(1);
  });

  it('también con las cuatro semanas señadas y sus equipos, aunque hasta pagar no pueda reservar otro', async () => {
    await settings({ depositFrom: 4, maxBalances: 0 });
    const over = {
      dates: MONDAYS,
      payType: 'sena',
      machineIds: [await machine('Radiofrecuencia')],
      total: 52000,
      deposit: 26000,
    };
    const first = await book(laura, over);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await book(laura, { ...over, dates: [...MONDAYS].reverse() });
    expect(again.status).toBe(201);
    expect(again.body.reservations.map((r) => r.id)).toEqual(first.body.reservations.map((r) => r.id));
    expect(again.body.amountDue).toBe(4 * 26000);
    expect(await Reservation.countDocuments({ tenant: lauraId })).toBe(4);
  });

  it('si cambió algo de lo que pide, no le cobra otra cosa: le dice que ese turno ya es suyo', async () => {
    await book(laura, { payType: 'sena', dates: [DAY, '2026-12-17'] });
    for (const over of [
      { dates: [DAY, '2026-12-17'] }, // ahora quiere pagar todo
      { payType: 'sena' }, // uno solo de los dos
      { payType: 'sena', dates: [DAY, '2026-12-17'], machineIds: [await machine('Radiofrecuencia')] },
    ]) {
      const error = await errorOf(book(laura, over));
      expect(error).toMatchObject({ code: 'SLOT_TAKEN', details: { date: DAY } });
      expect(error.message).toBe(
        'El turno del Jueves 10 de diciembre ya es tuyo: está en Mis reservas y falta pagarlo.',
      );
    }
    expect(await Reservation.countDocuments({ tenant: lauraId })).toBe(2);
  });

  it('una que ya venció, se canceló o es de otra no cuenta', async () => {
    const first = (await book(laura)).body.reservations[0];
    expect((await errorOf(book(martin))).message).toBe(
      'El horario del Jueves 10 de diciembre ya no está disponible. Elegí otro.',
    );
    await laura.post(`/api/bookings/${first.id}/cancel`);
    const second = (await book(laura)).body.reservations[0];
    expect(second.id).not.toBe(first.id);
    ctx.setNow(after(16));
    const third = (await book(laura)).body.reservations[0];
    expect(third.id).not.toBe(second.id);
    expect(new Date(third.holdUntil)).toEqual(after(31));
  });

  it('dos pedidos iguales a la vez dejan una sola reserva', async () => {
    const res = await Promise.all([book(laura), book(laura), book(laura)]);
    const ids = res.filter((r) => r.status === 201).map((r) => r.body.reservations[0].id);
    expect(new Set(ids).size).toBe(1);
    expect(await Reservation.countDocuments({ tenant: lauraId })).toBe(1);
  });
});

describe('si algo cambió mientras elegía', () => {
  it('otra le ganó un día: la página se entera de cuál', async () => {
    await book(martin, { dates: [MONDAYS[2]] });
    expect(await errorOf(book(laura, { dates: MONDAYS }))).toMatchObject({
      code: 'SLOT_TAKEN',
      message:
        'El horario del Lunes 14 de diciembre ya no está disponible. Lo sacamos de la reserva: revisá el monto antes de pagar.',
      details: { date: MONDAYS[2] },
    });
  });

  it('cambiaron los términos: hay que aceptarlos de nuevo', async () => {
    await yanina.patch('/api/settings').send({ terms: 'Reglas nuevas.' });
    const res = await book(laura);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TERMS_CHANGED');
  });

  it('un equipo dejó de alquilarse: dice cuál', async () => {
    const ids = [await machine('Radiofrecuencia'), await machine('Depiladora láser')];
    await Machine.updateOne({ _id: ids[1] }, { active: false });
    const res = await book(laura, { machineIds: ids });
    expect(res.status).toBe(409); // con ese código la página vuelve a pedir los equipos
    expect(res.body.error.message).toMatch(/^El equipo «Depiladora láser» ya no se alquila/);
    const unknown = await errorOf(book(laura, { machineIds: ['0'.repeat(24)] }));
    expect(unknown.message).toMatch(/^Un equipo de los que elegiste ya no se alquila/);
  });
});

describe('las reservas que no se pagaron', () => {
  /** Reserva, pasa algo con el pago y se vence. */
  async function letExpire(date, minute, meanwhile) {
    ctx.setNow(after(minute));
    const res = await book(laura, { dates: [date] });
    expect(res.status).toBe(201);
    await meanwhile?.(res.body.checkout);
    ctx.setNow(after(minute + 16));
    await ctx.services.jobsService.expireHolds();
  }
  const third = async () => (await book(laura, { dates: ['2026-12-14'] })).status;
  const payment = (status) => (checkout) =>
    ctx.services.paymentsService.applyPayment({ id: '1', status, external_reference: checkout.id });

  it('las que dejó sin intentar pagar la frenan', async () => {
    await letExpire('2026-12-10', 0);
    await letExpire('2026-12-11', 20);
    expect(await third()).toBe(409);
  });

  it.each(['rejected', 'in_process'])('las que quiso pagar y Mercado Pago dejó «%s», no', async (status) => {
    await letExpire('2026-12-10', 0, payment(status));
    await letExpire('2026-12-11', 20, payment(status));
    expect(await third()).toBe(201);
  });

  it('las que no tuvieron link, tampoco', async () => {
    mp.down = true;
    await letExpire('2026-12-10', 0);
    await letExpire('2026-12-11', 20);
    mp.down = false;
    expect(await Checkout.countDocuments({ url: null })).toBe(2);
    expect(await third()).toBe(201);
    // Pero si tuvo el link y no lo usó, esa sí: la tercera, y una más.
    await letExpire('2026-12-15', 60);
    expect(await third()).toBe(409);
  });
});

describe('seña desde cuatro turnos, con poca anticipación para reservar', () => {
  const sena = (dates) => book(laura, { dates, payType: 'sena' });

  it('las semanas que todavía no se pueden reservar no cuentan: con dos se paga el total', async () => {
    await settings({ depositFrom: 4, bookingWeeksAhead: 3 }); // hasta el domingo 20/12
    const two = await sena(['2026-12-10', '2026-12-17']);
    expect(two.status).toBe(409);
    expect(two.body.error).toMatchObject({
      code: 'DEPOSIT_NOT_ALLOWED',
      message: 'Con seña se reservan 4 turnos o más juntos. Para reservar estos 2, pagá el total.',
    });
    expect((await book(laura, { dates: ['2026-12-10', '2026-12-17'] })).status).toBe(201);
  });

  it('las ocupadas o cerradas sí: esas no las dejó afuera ella', async () => {
    await settings({ depositFrom: 4, bookingWeeksAhead: 4 }); // hasta el domingo 27/12
    // Martes 1, 8 (feriado), 15 y 22: los cuatro entran.
    expect((await sena(['2026-12-01', '2026-12-15', '2026-12-22'])).status).toBe(201);
    // Martes 15, 22 y 29 de diciembre y 5 de enero: los dos últimos todavía no se pueden.
    await Reservation.deleteMany({ tenant: lauraId });
    expect((await sena(['2026-12-15', '2026-12-22'])).status).toBe(409);
  });
});
