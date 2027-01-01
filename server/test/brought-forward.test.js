import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Reservation } from '../src/DAO/mongo/models/index.js';

/*
 * La administradora adelanta un turno sin que la profesional lo haya pedido: para cancelarlo y para cambiarlo de día se
 * cuenta la anticipación que tenía. «Hoy» es el miércoles 25/11/2026 a las 10; se devuelve todo con 7 días o más (con
 * menos, la mitad) y se cambia de día hasta 3 días antes. Los turnos son de 8 a 12 y salen $ 40.000.
 */
const H = (h) => h * 60;
const at = (date) => new Date(`${date}T10:00:00Z`); // ese día a las 7, antes de la hora del turno

let ctx, b1, b2, laura, yanina;
beforeEach(async () => {
  ctx = makeApp();
  const { boxes } = await seed();
  [b1, b2] = boxes.map((b) => String(b._id));
  laura = await loginAs(ctx.app, 'laura');
  yanina = await loginAs(ctx.app, 'yanina');
});

/** Un turno de Laura pagado entero, en el box 2. */
async function turnOn(date) {
  const res = await laura.post('/api/bookings').send({
    boxId: b2,
    dates: [date],
    start: H(8),
    end: H(12),
    payType: 'total',
    acceptTerms: true,
    termsVersion: 1,
  });
  await laura.post(`/api/payments/simulated/${res.body.checkout.id}`).send({ approve: true });
  return res.body.reservations[0].id;
}
const ask = (who, id, date, over) =>
  who.post(`/api/bookings/${id}/reschedule`).send({ boxId: b2, date, start: H(8), end: H(12), ...over });
async function move(...args) {
  const { status, body } = await ask(...args);
  expect(status, JSON.stringify(body)).toBe(200);
}
/** Cuánto le devuelven si cancela ese día. */
async function refundOn(date, id) {
  ctx.setNow(at(date));
  return (await laura.get(`/api/bookings/${id}/refund-preview`)).body.amount;
}
const lastMail = () => ctx.mailer.to('laura@demo.com').at(-1).text;
const KEEPS =
  /la anticipación para cancelarlo o cambiarlo de día se cuenta como si no te lo hubiéramos cambiado/;

describe('si la administración adelanta un turno sin que se lo pidan', () => {
  it('conserva la anticipación que tenía para cancelarlo y para cambiarlo de día, y el mail se lo dice', async () => {
    const id = await turnOn('2026-12-10');
    await move(yanina, id, '2026-11-28');
    expect(lastMail()).toMatch(KEEPS);
    const { body } = await laura.get(`/api/bookings/${id}/refund-preview`);
    expect(body).toMatchObject({ amount: 40000, rule: expect.stringMatching(/antes de cambiarlo\)/) });
    await move(laura, id, '2026-12-11');
    expect(lastMail()).not.toMatch(KEEPS);
    // Ahora lo movió ella: se cuenta desde la fecha más temprana que tuvo por cambios suyos, el 10/12.
    expect((await Reservation.findById(id)).noticeFrom?.date).toBeUndefined();
    expect(await refundOn('2026-12-03', id)).toBe(40000);
    expect(await refundOn('2026-12-04', id)).toBe(20000);
  });

  it('no gana más de la que tenía: cuenta la fecha de antes, no el día en que se lo cambiaron', async () => {
    const id = await turnOn('2026-12-03');
    await move(yanina, id, '2026-12-02');
    expect(await refundOn('2026-11-26', id)).toBe(40000);
    expect(await refundOn('2026-11-27', id)).toBe(20000);
    ctx.setNow(at('2026-12-01'));
    expect((await ask(laura, id, '2026-12-11')).body.error.message).toMatch(/^Ya es tarde/);
  });

  it('si se lo mueve varias veces, vale la fecha que tenía al principio; si queda más lejos, la nueva', async () => {
    const id = await turnOn('2026-12-10');
    await move(yanina, id, '2026-11-28');
    await move(yanina, id, '2026-11-30');
    expect(await refundOn('2026-11-27', id)).toBe(40000);
    await move(yanina, id, '2026-12-21');
    expect(lastMail()).not.toMatch(KEEPS);
    expect(await refundOn('2026-12-14', id)).toBe(40000);
    expect(await refundOn('2026-12-15', id)).toBe(20000);
  });

  it('a quien ya lo había movido por su cuenta no le saca nada ni le regala días', async () => {
    await yanina.patch('/api/settings').send({ rescheduleMax: 2 });
    const id = await turnOn('2026-12-03');
    await move(laura, id, '2026-12-17'); // desde acá, la devolución se cuenta desde el 3/12
    await move(yanina, id, '2026-12-02');
    expect(await refundOn('2026-11-26', id)).toBe(40000);
    expect(await refundOn('2026-11-27', id)).toBe(20000);
    // Para cambiarlo de día vale la fecha que tenía, el 17/12: le quedaba un cambio y lo puede usar.
    ctx.setNow(at('2026-11-30'));
    await move(laura, id, '2026-12-18');
  });

  it('si lo pidió ella, se cuenta desde la fecha nueva', async () => {
    const id = await turnOn('2026-12-10');
    await move(yanina, id, '2026-11-28', { boxId: b1, requested: true });
    expect(lastMail()).not.toMatch(KEEPS);
    expect(await refundOn('2026-11-25', id)).toBe(20000);
  });

  it('si además la pasa de consultorio y ella elige otro día, se cuenta desde el que elige', async () => {
    const id = await turnOn('2026-12-10');
    await move(yanina, id, '2026-11-28', { boxId: b1 });
    await move(laura, id, '2026-12-18');
    expect(await refundOn('2026-12-11', id)).toBe(40000); // con el 10/12 ya sería tarde
    expect(await refundOn('2026-12-12', id)).toBe(20000);
  });

  it('si además la pasa de consultorio y ella dice que le sirve, sigue contando la anticipación que tenía', async () => {
    const id = await turnOn('2026-12-10');
    await move(yanina, id, '2026-11-28', { boxId: b1 });
    const { boxChange } = (await laura.get(`/api/bookings/${id}`)).body.reservation;
    await laura.post(`/api/bookings/${id}/box-change/confirm`).send({ at: boxChange.at });
    expect(await refundOn('2026-11-26', id)).toBe(40000);
  });
});
