import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Box, Checkout, Machine, Refund, Reservation, User } from '../src/DAO/mongo/models/index.js';

/*
 * Pagos que llegan cuando ya no se los espera: después del plazo, con Mercado Pago caído, o con el servidor cortado en el
 * medio. "Hoy" es el miércoles 25/11/2026 a las 10:00; cada turno de 4 horas sale $40.000 y la seña es la mitad.
 */
const at = (hour) => hour * 60;
const DAY = '2026-12-10'; // jueves, libre en los tres boxes
const after = (minutes) => new Date(FIXED_NOW.getTime() + minutes * 60_000);

/** Mercado Pago de mentira: pagos, consultas y devoluciones. down: qué no contesta. */
function fakeMercadoPago() {
  const payments = new Map();
  const mp = { refunds: [], down: new Set() };
  const answer = (what, value) => {
    if (mp.down.has(what)) throw Object.assign(new Error('Mercado Pago no respondió'), { status: 500 });
    return value;
  };
  mp.createPreference = async () =>
    answer('preference', { id: 'pref-1', init_point: 'https://mp.test/pagar' });
  mp.getPayment = async (id) => answer('payment', { ...payments.get(String(id)) });
  mp.searchPayments = async (ref) =>
    answer(
      'search',
      [...payments.values()].filter((p) => p.external_reference === ref),
    );
  mp.refundPayment = async (paymentId, amount) => {
    mp.refunds.push({ paymentId: String(paymentId), amount });
    return { id: `dev-${mp.refunds.length}`, status: 'approved' };
  };
  /** Un pago de ese cobro, en el estado que se diga. Devuelve su número. */
  mp.pay = (checkout, { id = '9001', status = 'approved', amount = checkout.amount } = {}) => {
    payments.set(id, {
      id: Number(id),
      status,
      transaction_amount: amount,
      currency_id: 'ARS',
      external_reference: checkout.id,
    });
    return id;
  };
  return mp;
}

let ctx, mp, b2, b3, laura, martin, yanina, laser;

beforeEach(async () => {
  mp = fakeMercadoPago();
  ctx = makeApp({}, { mp });
  const { boxes } = await seed();
  [b2, b3] = [String(boxes[1]._id), String(boxes[2]._id)];
  laura = await loginAs(ctx.app, 'laura');
  martin = await loginAs(ctx.app, 'martin');
  yanina = await loginAs(ctx.app, 'yanina');
  laser = String((await Machine.findOne({ name: 'Depiladora láser' }))._id);
});

const notice = (id) => request(ctx.app).post(`/api/payments/mp/webhook?type=payment&data.id=${id}`).send({});
const everyMinute = () => ctx.services.jobsService.expireHolds();
const saved = (id) => Reservation.findById(id).lean();
const mails = (who, about) => ctx.mailer.to(`${who}@demo.com`).filter((m) => about.test(m.subject));

/** Reserva y devuelve { id, ids, checkout }. */
async function book(who, over = {}) {
  const { status, body } = await who.post('/api/bookings').send({
    boxId: b2,
    dates: [DAY],
    start: at(8),
    end: at(12),
    payType: 'total',
    acceptTerms: true,
    termsVersion: 1,
    ...over,
  });
  expect(status, JSON.stringify(body)).toBe(201);
  return {
    id: body.reservations[0].id,
    ids: body.reservations.map((r) => r.id),
    checkout: body.checkout,
  };
}
/** Un turno ya pagado. */
async function paidTurn(who, over, paymentId = '8001') {
  const turn = await book(who, over);
  expect((await notice(mp.pay(turn.checkout, { id: paymentId }))).status).toBe(200);
  return turn;
}

describe('un pago que se aprueba después del plazo', () => {
  /** Mercado Pago lo deja en revisión, se vence el plazo (la tarea de cada minuto suelta el turno) y a los 40 minutos se aprueba. */
  async function approveLate(turn, meanwhile) {
    await notice(mp.pay(turn.checkout, { status: 'in_process' }));
    ctx.setNow(after(20));
    await everyMinute();
    expect((await saved(turn.id)).status).toBe('vencida');
    await meanwhile?.();
    ctx.setNow(after(40));
    return notice(mp.pay(turn.checkout));
  }

  it('confirma el turno si nadie lo tomó, aunque ya figure vencido', async () => {
    const turn = await book(laura, { dates: [DAY, '2026-12-17'], payType: 'sena' });
    expect((await approveLate(turn)).status).toBe(200);
    for (const id of turn.ids) {
      const r = await saved(id);
      expect(r).toMatchObject({ status: 'confirmada', paid: 20000 });
      expect(r.payments).toHaveLength(1);
      expect(r).not.toHaveProperty('holdUntil');
    }
    expect((await Checkout.findById(turn.checkout.id)).status).toBe('aprobado');
    expect(mails('laura', /^Reservas confirmadas/)).toHaveLength(1);
    expect(mp.refunds).toEqual([]);
    // Y ya no se lo lleva nadie más.
    const clash = await martin.post('/api/bookings').send({
      boxId: b2,
      dates: [DAY],
      start: at(8),
      end: at(12),
      payType: 'total',
      acceptTerms: true,
      termsVersion: 1,
    });
    expect(clash.status).toBe(409);
  });

  it('si de los que reservó juntos uno ya lo tomó otra, se devuelve todo y no queda ninguno', async () => {
    const turn = await book(laura, { dates: [DAY, '2026-12-17'] });
    await approveLate(turn, () => paidTurn(martin, { dates: ['2026-12-17'] }));
    for (const id of turn.ids) expect(await saved(id)).toMatchObject({ status: 'vencida', paid: 0 });
    expect((await Checkout.findById(turn.checkout.id)).status).toBe('sin_turno');
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 80000 }]);
    expect(mails('laura', /^Te devolvemos/)[0].text).toContain(
      'llegó cuando alguno de esos turnos ya no estaba disponible',
    );
  });

  it('no confirma en un consultorio que ya no se alquila, ni un turno que ya empezó', async () => {
    const turn = await book(laura);
    await approveLate(turn, () => Box.updateOne({ _id: b2 }, { active: false }));
    expect((await saved(turn.id)).status).toBe('vencida');
    expect(mp.refunds).toHaveLength(1);

    await Box.updateOne({ _id: b2 }, { active: true });
    ctx.setNow(FIXED_NOW);
    const today = await book(laura, { dates: ['2026-11-25'], start: at(12), end: at(16) });
    ctx.setNow(new Date('2026-11-25T15:05:00Z')); // 12:05: ya empezó, y el plazo venció hace rato
    await everyMinute();
    await notice(mp.pay(today.checkout, { id: '9002' }));
    expect((await saved(today.id)).status).toBe('vencida');
    expect(mp.refunds.at(-1)).toEqual({ paymentId: '9002', amount: 40000 });
  });

  it('dentro del plazo se puede pagar aunque el turno ya haya empezado', async () => {
    ctx.setNow(new Date('2026-11-25T14:58:00Z')); // 11:58
    const turn = await book(laura, { dates: ['2026-11-25'], start: at(12), end: at(16) });
    ctx.setNow(new Date('2026-11-25T15:05:00Z'));
    const again = await laura.post(`/api/bookings/${turn.id}/checkout`);
    expect(again.status).toBe(200);
    await notice(mp.pay(again.body.checkout));
    expect(await saved(turn.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
  });

  describe('si la reserva tenía un equipo', () => {
    it('lo conserva si sigue libre', async () => {
      const turn = await book(martin, { boxId: b3, machineIds: [laser] });
      await approveLate(turn);
      const r = await saved(turn.id);
      expect(r).toMatchObject({ status: 'confirmada', total: 60000, paid: 60000 });
      expect(r.machines.map((m) => m.name)).toEqual(['Depiladora láser']);
    });

    it('si ya lo tiene otra a esa hora, se devuelve: no puede estar en dos turnos', async () => {
      const mine = await paidTurn(laura);
      const turn = await book(martin, { boxId: b3, machineIds: [laser] });
      await approveLate(turn, async () => {
        const rent = await laura
          .post(`/api/bookings/${mine.id}/machines`)
          .send({ machineId: laser, start: at(10), end: at(12) });
        expect(rent.status, JSON.stringify(rent.body)).toBe(201);
        await notice(mp.pay(rent.body.checkout, { id: '8002' }));
      });
      expect((await saved(mine.id)).machines).toHaveLength(1);
      expect(await saved(turn.id)).toMatchObject({ status: 'vencida', paid: 0 });
      expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 60000 }]);
    });

    it('también en el minuto antes de que se pase a vencida', async () => {
      const mine = await paidTurn(laura);
      const turn = await book(martin, { boxId: b3, machineIds: [laser] });
      ctx.setNow(after(16)); // venció, pero la tarea todavía no corrió
      const rent = await laura
        .post(`/api/bookings/${mine.id}/machines`)
        .send({ machineId: laser, start: at(8), end: at(12) });
      await notice(mp.pay(rent.body.checkout, { id: '8002' }));
      await notice(mp.pay(turn.checkout));
      expect((await saved(turn.id)).status).toBe('pendiente_pago');
      expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 60000 }]);
    });

    it('si ese equipo ya no se alquila, también se devuelve', async () => {
      const turn = await book(martin, { boxId: b3, machineIds: [laser] });
      await approveLate(turn, () => Machine.updateOne({ _id: laser }, { active: false }));
      expect((await saved(turn.id)).status).toBe('vencida');
      expect(mp.refunds).toHaveLength(1);
    });
  });
});

describe('si el servidor se corta con un pago en el medio', () => {
  const cut = { status: 'aprobado', lastPaymentStatus: 'approved', mpPaymentId: '9001' };
  /** Como queda un cobro si se corta después de tomarlo y antes de aplicarlo. */
  const cutAfterTaking = (checkout) =>
    Checkout.updateOne({ _id: checkout.id }, { ...cut, takenAt: FIXED_NOW });
  /** Y si se corta después de aplicarlo, antes de anotar que terminó. */
  const cutBeforeEnd = (checkout) => Checkout.updateOne({ _id: checkout.id }, { $unset: { settledAt: 1 } });
  const open = (id) => Checkout.findById(id).lean();

  it('la tarea de cada minuto confirma la reserva, una sola vez', async () => {
    const turn = await book(laura, { payType: 'sena' });
    mp.pay(turn.checkout);
    await cutAfterTaking(turn.checkout);
    // Mercado Pago avisa de nuevo: ese cobro ya figura tomado.
    expect((await notice('9001')).status).toBe(200);
    ctx.setNow(after(1));
    await everyMinute(); // puede estar aplicándolo otro
    expect((await saved(turn.id)).status).toBe('pendiente_pago');

    ctx.setNow(after(2));
    await Promise.all([everyMinute(), everyMinute()]);
    await everyMinute();
    ctx.setNow(after(5));
    await everyMinute();
    const r = await saved(turn.id);
    expect(r).toMatchObject({ status: 'confirmada', paid: 20000 });
    expect(r.payments).toHaveLength(1);
    expect(r.payments[0]).toMatchObject({ mpPaymentId: '9001', amount: 20000 });
    expect(await open(turn.checkout.id)).toMatchObject({ status: 'aprobado', settledAt: expect.any(Date) });
    expect(mails('laura', /^Reserva confirmada/)).toHaveLength(1);
    expect(mails('yanina', /^Nueva reserva/)).toHaveLength(1);
    expect(mp.refunds).toEqual([]);
  });

  it('si el turno ya no está, devuelve la plata, una sola vez', async () => {
    const turn = await book(laura);
    mp.pay(turn.checkout);
    await cutAfterTaking(turn.checkout);
    await Reservation.updateOne({ _id: turn.id }, { status: 'vencida' }); // el servidor estuvo caído hasta que venció
    await paidTurn(martin);
    ctx.setNow(after(30));
    await everyMinute();
    await everyMinute();
    expect(await saved(turn.id)).toMatchObject({ status: 'vencida', paid: 0 });
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 40000 }]);
    expect(await Refund.countDocuments()).toBe(1);
    expect(mails('laura', /^Te devolvemos/)).toHaveLength(1);
    expect((await open(turn.checkout.id)).status).toBe('sin_turno');
  });

  it('si se cortó cuando ya estaba confirmada, no la suma de nuevo', async () => {
    const turn = await paidTurn(laura, {}, '9001');
    await cutBeforeEnd(turn.checkout);
    ctx.setNow(after(3));
    await everyMinute();
    await everyMinute();
    const r = await saved(turn.id);
    expect(r).toMatchObject({ status: 'confirmada', paid: 40000 });
    expect(r.payments).toHaveLength(1);
    expect(mp.refunds).toEqual([]);
  });

  it('si se cortó con la devolución ya anotada, no confirma el turno: esa plata vuelve', async () => {
    const turn = await book(laura);
    mp.pay(turn.checkout);
    await cutAfterTaking(turn.checkout);
    await Refund.create({
      tenant: (await saved(turn.id)).tenant,
      amount: 40000,
      reason: 'sobrante',
      method: 'mp',
      mpPaymentId: '9001',
      idempotencyKey: 'x',
    });
    ctx.setNow(after(3));
    await everyMinute();
    expect((await saved(turn.id)).status).toBe('pendiente_pago');
    await ctx.services.jobsService.processRefunds();
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 40000 }]);
  });

  it('un saldo se suma una sola vez', async () => {
    const turn = await paidTurn(laura, { payType: 'sena' });
    const { checkout } = (await laura.post(`/api/bookings/${turn.id}/balance`).send({})).body;
    mp.pay(checkout);
    await cutAfterTaking(checkout);
    ctx.setNow(after(3));
    await everyMinute();
    expect(await saved(turn.id)).toMatchObject({ paid: 40000 });
    await cutBeforeEnd(checkout); // y si se volviera a cortar
    ctx.setNow(after(10));
    await everyMinute();
    const r = await saved(turn.id);
    expect(r.paid).toBe(40000);
    expect(r.payments.map((p) => p.kind)).toEqual(['sena', 'saldo']);
    expect(mp.refunds).toEqual([]);
    expect((await open(checkout.id)).status).toBe('aprobado');
  });

  it('un saldo que mientras tanto se cobró en efectivo vuelve', async () => {
    const turn = await paidTurn(laura, { payType: 'sena' });
    const { checkout } = (await laura.post(`/api/bookings/${turn.id}/balance`).send({})).body;
    mp.pay(checkout);
    await cutAfterTaking(checkout);
    await yanina.post(`/api/bookings/${turn.id}/balance`).send({});
    ctx.setNow(after(3));
    await everyMinute();
    expect((await saved(turn.id)).paid).toBe(40000);
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 20000 }]);
    expect((await open(checkout.id)).status).toBe('saldo_de_mas');
  });

  it('un equipo se suma una sola vez', async () => {
    const turn = await paidTurn(laura);
    const { checkout } = (
      await laura
        .post(`/api/bookings/${turn.id}/machines`)
        .send({ machineId: laser, start: at(8), end: at(10) })
    ).body;
    mp.pay(checkout);
    await cutAfterTaking(checkout);
    ctx.setNow(after(3));
    await everyMinute();
    await cutBeforeEnd(checkout);
    ctx.setNow(after(10));
    await everyMinute();
    const r = await saved(turn.id);
    expect(r).toMatchObject({ total: 50000, paid: 50000 });
    expect(r.machines).toHaveLength(1);
    expect(mp.refunds).toEqual([]);
  });

  it('si Mercado Pago no contesta, lo completa en otra vuelta', async () => {
    const turn = await book(laura);
    mp.pay(turn.checkout);
    await cutAfterTaking(turn.checkout);
    mp.down.add('payment');
    ctx.setNow(after(3));
    await everyMinute();
    expect((await saved(turn.id)).status).toBe('pendiente_pago');
    mp.down.clear();
    ctx.setNow(after(4));
    await everyMinute();
    expect((await saved(turn.id)).status).toBe('confirmada');
  });

  it('también con los que se cortaron antes de que se anotara; a los que estaban bien no les hace nada', async () => {
    const fine = await paidTurn(martin, { dates: ['2026-12-11'] });
    const turn = await book(laura);
    mp.pay(turn.checkout);
    await Checkout.updateOne({ _id: turn.checkout.id }, cut);
    await Checkout.collection.updateMany({}, { $unset: { takenAt: 1, settledAt: 1 } });
    await Checkout.collection.updateMany({}, { $set: { updatedAt: after(-10) } });
    ctx.mailer.sent.length = 0;
    await everyMinute();
    expect(await saved(turn.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
    expect(await saved(fine.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
    expect((await open(fine.checkout.id)).settledAt).toBeInstanceOf(Date);
    expect(ctx.mailer.to('martin@demo.com')).toEqual([]);
    expect(mails('laura', /^Reserva confirmada/)).toHaveLength(1);
  });
});

describe('si Mercado Pago no contesta', () => {
  it('con la cuenta caída, el aviso da error para que lo repita, y al volver se confirma', async () => {
    const turn = await book(laura);
    mp.pay(turn.checkout);
    const { mpAccountService } = ctx.services;
    const working = mpAccountService.client;
    mpAccountService.client = async () => {
      throw Object.assign(new Error('sin cuenta'), { status: 409, code: 'MP_SIN_CUENTA' });
    };
    expect((await notice('9001')).status).toBe(500);
    expect((await laura.get('/api/settings')).body.settings.canCharge).toBe(false);
    mpAccountService.client = working;
    expect((await notice('9001')).status).toBe(200);
    expect((await saved(turn.id)).status).toBe('confirmada');
    expect((await laura.get('/api/settings')).body.settings.canCharge).toBe(true);
  });

  it('si no se pudo averiguar si se puede cobrar, los ajustes salen igual y no dicen que no', async () => {
    ctx.services.mpAccountService.client = async () => {
      throw new Error('se cortó');
    };
    const res = await laura.get('/api/settings');
    expect(res.status).toBe(200);
    expect(res.body.settings).toMatchObject({ canCharge: true, termsVersion: 1 });
  });

  it('al volver de pagar se sigue esperando, no es un error', async () => {
    const turn = await book(laura);
    mp.pay(turn.checkout);
    const back = () => laura.get(`/api/payments/checkouts/${turn.checkout.id}?sync=1`);
    for (const what of ['search', 'payment']) {
      mp.down.add(what);
      const res = await back();
      expect(res.status).toBe(200);
      expect(res.body.checkout.status).toBe('abierto');
      mp.down.clear();
    }
    expect((await back()).body).toMatchObject({
      checkout: { status: 'aprobado' },
      reservations: [{ status: 'confirmada' }],
    });
  });

  it('si no da el link, dice hasta qué hora está guardado el turno', async () => {
    const turn = await paidTurn(laura, { payType: 'sena' });
    mp.down.add('preference');
    const other = await book(laura, { dates: ['2026-12-11'] });
    const many = await book(laura, { dates: ['2026-12-14', '2026-12-15'] });
    expect(other.checkout).toBeNull();
    const pay = async (id, what) => (await laura.post(`/api/bookings/${id}/${what}`).send({})).body.error;
    expect(await pay(other.id, 'checkout')).toMatchObject({
      message: 'No pudimos abrir Mercado Pago. Tu turno está guardado hasta las 10:15: probá de nuevo.',
    });
    expect((await pay(many.id, 'checkout')).message).toMatch(/Tus turnos están guardados hasta las 10:15/);
    expect((await pay(turn.id, 'balance')).message).toBe(
      'No pudimos abrir Mercado Pago. Probá de nuevo en un rato.',
    );
  });
});

describe('por qué se devuelve un pago, a las dos', () => {
  const WEEKS = [DAY, '2026-12-17'];
  const reasons = () => [
    mails('laura', /^Te devolvemos/).at(-1).text,
    mails('yanina', /^Un pago que se devuelve/).at(-1).text,
  ];

  it.each([
    ['canceló la reserva', [DAY], 1, 'esa reserva ya estaba cancelada'],
    ['canceló una de las que reservó juntas', WEEKS, 1, 'uno de esos turnos ya estaba cancelado'],
    ['canceló todas', WEEKS, 2, 'esas reservas ya estaban canceladas'],
  ])('si %s mientras pagaba', async (_what, dates, cancelled, why) => {
    const turn = await book(laura, { dates });
    for (const id of turn.ids.slice(0, cancelled)) await laura.post(`/api/bookings/${id}/cancel`);
    await notice(mp.pay(turn.checkout));
    for (const text of reasons()) expect(text).toContain(why);
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: turn.checkout.amount }]);
  });

  it('si pagó dos veces', async () => {
    const turn = await paidTurn(laura, { dates: WEEKS });
    await notice(mp.pay(turn.checkout));
    expect(mails('laura', /^Te devolvemos/)[0].text).toContain('(esos turnos ya estaban pagados)');
  });
});

describe('pagar una reserva que ya no espera el pago', () => {
  const errorOf = async (id) => (await laura.post(`/api/bookings/${id}/checkout`)).body.error;

  it('dice qué pasó: se venció, ya está confirmada o se canceló', async () => {
    const turn = await book(laura);
    ctx.setNow(after(16));
    const expired = {
      code: 'HOLD_EXPIRED',
      message: 'Se venció el tiempo para pagar y el turno se liberó. Reservalo de nuevo.',
    };
    expect(await errorOf(turn.id)).toMatchObject(expired); // la tarea todavía no corrió
    await everyMinute();
    expect(await errorOf(turn.id)).toMatchObject(expired);
    const paid = await paidTurn(laura, { dates: ['2026-12-11'] });
    expect((await errorOf(paid.id)).message).toBe('Ese turno ya está confirmado.');
    const dropped = await book(laura, { dates: ['2026-12-14'] });
    await laura.post(`/api/bookings/${dropped.id}/cancel`);
    expect((await errorOf(dropped.id)).message).toBe('Esa reserva ya está cancelada.');
  });
});

describe('otro pago con un link que ya se usó', () => {
  it('si llega en dos partes, las dos vuelven y nadie dice que el turno está pagado', async () => {
    const turn = await book(laura);
    await notice(mp.pay(turn.checkout, { id: '9001', amount: 15000 }));
    await notice(mp.pay(turn.checkout, { id: '9002', amount: 25000 }));
    await notice('9002'); // el mismo aviso, repetido
    expect(mp.refunds.map((r) => r.amount)).toEqual([15000, 25000]);
    expect((await saved(turn.id)).status).toBe('pendiente_pago');
    const [second] = mails('laura', /^Te devolvemos \$25\.000/);
    expect(second.text).toMatch(
      /ese link de pago ya se había usado; si te falta pagar, hacelo desde Mis reservas/,
    );
    expect(mails('laura', /^Te devolvemos/)).toHaveLength(2);
    expect(mails('yanina', /^Un pago que se devuelve/)).toHaveLength(2);
    expect(mails('yanina', /./).some((m) => /ya estaba pagado/.test(m.text))).toBe(false);
  });

  it('si la primera vez quedó pago, sí: el segundo está repetido', async () => {
    const turn = await paidTurn(laura);
    await notice(mp.pay(turn.checkout, { id: '9002' }));
    const [repeated] = mails('laura', /^Te devolvemos/);
    expect(repeated.text).toMatch(/\(ese turno ya estaba pagado\)/);
  });
});

describe('suspender una cuenta que tiene turnos sin pagar', () => {
  const suspend = async () =>
    yanina.patch(`/api/users/${(await User.findOne({ email: 'laura@demo.com' }))._id}/status`).send({
      status: 'suspendido',
    });

  it('se liberan: no los puede pagar y quedárselos, y si usa un link abierto se le devuelve', async () => {
    const paid = await paidTurn(laura, { dates: ['2026-12-11'] });
    const turn = await book(laura, { dates: [DAY, '2026-12-17'], payType: 'sena' });
    expect((await suspend()).status).toBe(200);
    for (const id of turn.ids) expect((await saved(id)).status).toBe('cancelada');
    expect((await saved(paid.id)).status).toBe('confirmada'); // lo pagado sigue en pie
    const [mail] = mails('laura', /^Tu cuenta fue suspendida/);
    expect(mail.text).toMatch(/Los 2 turnos que te faltaba pagar se liberaron\./);
    expect((await book(martin)).id).toBeTruthy(); // ya lo puede tomar otra

    await notice(mp.pay(turn.checkout));
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 40000 }]);
    for (const id of turn.ids) expect((await saved(id)).status).toBe('cancelada');
  });

  it('sin nada pendiente, el mail es el de siempre', async () => {
    await suspend();
    expect(mails('laura', /^Tu cuenta fue suspendida/)[0].text).not.toMatch(/liber/);
  });
});
