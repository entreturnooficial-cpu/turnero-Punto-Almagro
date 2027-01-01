import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Refund, Reservation } from '../src/DAO/mongo/models/index.js';

/*
 * Al cancelar se manda cuánto se le mostró que se devuelve. Si con la ventana abierta pasó a ser otra cosa, no se cancela:
 * se le dice cuánto es ahora. El turno es el jueves 3/12 de 8 a 12 ($ 40.000): hasta el 26/11 a las 8 se devuelve todo.
 */
const H = (h) => h * 60;
const IN_TIME = new Date('2026-11-26T10:59:00Z'); // 7:59
const LATE = new Date('2026-11-26T11:01:00Z'); // 8:01

let ctx, boxId, laura, yanina;
beforeEach(async () => {
  ctx = makeApp();
  const { boxes } = await seed();
  boxId = String(boxes[1]._id);
  laura = await loginAs(ctx.app, 'laura');
  yanina = await loginAs(ctx.app, 'yanina');
});

async function paidTurn(payType = 'total') {
  const slot = { boxId, dates: ['2026-12-03'], start: H(8), end: H(12) };
  const { body } = await laura
    .post('/api/bookings')
    .send({ ...slot, payType, acceptTerms: true, termsVersion: 1 });
  await laura.post(`/api/payments/simulated/${body.checkout.id}`).send({ approve: true });
  return body.reservations[0].id;
}
const preview = async (id) => (await laura.get(`/api/bookings/${id}/refund-preview`)).body;
const cancel = (who, id, body) => who.post(`/api/bookings/${id}/cancel`).send(body);

describe('cancelar con lo que se mostró', () => {
  it('si pasó el plazo mientras miraba, no cancela y dice cuánto es ahora; con ese monto, sí', async () => {
    const id = await paidTurn();
    ctx.setNow(IN_TIME);
    const shown = (await preview(id)).amount;
    expect(shown).toBe(40000);
    ctx.setNow(LATE);
    ctx.mailer.sent.length = 0;
    const late = await cancel(laura, id, { refund: shown });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatchObject({
      code: 'REFUND_CHANGED',
      message: expect.stringMatching(/ahora son \$20\.000\. Si igual querés cancelar, confirmalo de nuevo\./),
      details: { amount: 20000, rule: expect.stringMatching(/con menos de 7 días/) },
    });
    expect((await Reservation.findById(id)).status).toBe('confirmada');
    expect(await Refund.countDocuments()).toBe(0);
    expect(ctx.mailer.sent).toHaveLength(0);

    const res = await cancel(laura, id, { refund: (await preview(id)).amount });
    expect(res.status).toBe(200);
    expect(res.body.refund.amount).toBe(20000);
  });

  it('si ya no se devuelve nada, lo dice así', async () => {
    await yanina.patch('/api/settings').send({ lateRefundPct: 0 });
    const id = await paidTurn();
    ctx.setNow(LATE);
    const late = await cancel(laura, id, { refund: 40000 });
    expect(late.body.error.message).toMatch(/ahora no se devuelve nada\./);
    expect(late.body.error.details.rule).toBe(
      'Cancelás con menos de 7 días de anticipación: no se devuelve nada.',
    );
  });

  it('a la administradora también: si entró un pago mientras miraba, lo ve antes de cancelar', async () => {
    const id = await paidTurn('sena');
    await yanina.post(`/api/bookings/${id}/balance`).send({ method: 'efectivo' });
    expect((await cancel(yanina, id, { refund: 20000 })).status).toBe(409);
    expect((await cancel(yanina, id, { refund: 40000 })).status).toBe(200);
  });

  it('la página de antes no manda nada y cancela igual', async () => {
    const id = await paidTurn();
    ctx.setNow(LATE);
    expect((await laura.post(`/api/bookings/${id}/cancel`)).body.refund.amount).toBe(20000);
  });
});
