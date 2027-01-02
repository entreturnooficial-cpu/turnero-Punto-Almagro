import crypto from 'node:crypto';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Reservation } from '../src/DAO/mongo/models/index.js';
import { Checkout, Refund } from '../src/DAO/mongo/models/index.js';
import { isValidSignature } from '../src/adapters/mercadopago.adapter.js';
import { detectFileType } from '../src/adapters/storage.adapter.js';

const H = (h) => h * 60;
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 32)]);

function setup(options) {
  const ctx = makeApp(options?.env, { mp: options?.mp });
  return ctx;
}

async function prepare(options) {
  const ctx = setup(options);
  const data = await seed();
  const [b1, b2] = data.boxes.map((b) => String(b._id));
  const agents = {
    laura: await loginAs(ctx.app, 'laura'),
    martin: await loginAs(ctx.app, 'martin'),
    yanina: await loginAs(ctx.app, 'yanina'),
  };
  const book = (who, extra = {}) =>
    agents[who].post('/api/bookings').send({
      boxId: b2,
      dates: ['2026-11-26'],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
      ...extra,
    });
  return { ctx, data, b1, b2, ...agents, book };
}

describe('Mercado Pago simulado (sin credenciales)', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  const simulate = (agent, checkoutId, approve = true) =>
    agent.post(`/api/payments/simulated/${checkoutId}`).send({ approve });

  it('reservar por MP devuelve el link del simulador; aprobar confirma la reserva', async () => {
    const booked = await t.book('laura', { method: 'mp', payType: 'sena' });
    expect(booked.status).toBe(201);
    const { checkout } = booked.body;
    expect(checkout).toMatchObject({ provider: 'simulado', amount: 20000 });
    expect(checkout.url).toBe(`http://localhost:5173/pago/simulado?checkout=${checkout.id}`);

    const res = await simulate(t.laura, checkout.id);
    expect(res.status).toBe(200);
    expect(res.body.checkout.status).toBe('aprobado');
    expect(res.body.reservations[0]).toMatchObject({ status: 'confirmada', paid: 20000, balance: 20000 });

    const mail = t.ctx.mailer.to('laura@demo.com')[0];
    expect(mail.subject).toBe('Reserva confirmada · Jue 26/11, 8 a 12 h');
    expect(mail.text).toContain('Seña de $20.000 por Mercado Pago.');
    expect(mail.text).toContain('Saldo a abonar antes del turno: $20.000');
    expect(t.ctx.mailer.to('yanina@demo.com')[0].subject).toBe(
      'Nueva reserva: Laura Gómez · Jue 26/11, 8 a 12 h',
    );
  });

  it('un pago aplicado dos veces cuenta una sola vez y el pago de más se devuelve entero', async () => {
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    await simulate(t.laura, checkout.id);
    await simulate(t.laura, checkout.id);
    const r = await Reservation.findOne({ tenant: t.data.users.laura._id, date: '2026-11-26' });
    expect(r.paid).toBe(40000);
    expect(r.payments).toHaveLength(1);
    const refund = await Refund.findOne({ reason: 'sobrante' });
    expect(refund).toMatchObject({ amount: 40000, status: 'hecha', method: 'mp' });
    expect(t.ctx.mailer.to('laura@demo.com').map((m) => m.subject)).toEqual([
      'Reserva confirmada · Jue 26/11, 8 a 12 h',
      'Te devolvemos $40.000',
      'Te devolvimos $40.000',
    ]);
  });

  it('un pago rechazado no confirma; se puede pedir otro link mientras dure la retención', async () => {
    const booked = await t.book('laura', { method: 'mp' });
    const res = await simulate(t.laura, booked.body.checkout.id, false);
    expect(res.body.checkout).toMatchObject({ status: 'abierto', lastPaymentStatus: 'rejected' });
    expect(res.body.reservations[0].status).toBe('pendiente_pago');
    const again = await t.laura.post(`/api/bookings/${booked.body.reservations[0].id}/checkout`);
    expect(again.status).toBe(200);
    expect(again.body.checkout.id).not.toBe(booked.body.checkout.id);
  });

  it('un pago que llega tarde confirma si el turno sigue libre', async () => {
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    t.ctx.setNow(new Date(FIXED_NOW.getTime() + 30 * 60 * 1000));
    const res = await simulate(t.laura, checkout.id);
    expect(res.body.reservations[0].status).toBe('confirmada');
  });

  it('un pago que llega tarde con el turno ya tomado avisa para devolver la plata', async () => {
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    t.ctx.setNow(new Date(FIXED_NOW.getTime() + 30 * 60 * 1000));
    expect((await t.book('martin')).status).toBe(201);
    const res = await simulate(t.laura, checkout.id);
    expect(res.body.checkout.status).toBe('sin_turno');
    expect(res.body.reservations[0].status).toBe('pendiente_pago');
    expect(t.ctx.mailer.to('laura@demo.com')[0].subject).toBe('Te devolvemos $40.000');
    expect(await Refund.findOne({ reason: 'sobrante' })).toMatchObject({ amount: 40000, status: 'hecha' });
    const mail = t.ctx.mailer.to('yanina@demo.com')[0];
    expect(mail.subject).toBe('Un pago que se devuelve: Laura Gómez · Jue 26/11, 8 a 12 h');
    expect(mail.text).toMatch(/pero llegó cuando el turno ya no estaba disponible/);
  });

  it('nadie simula pagos ajenos', async () => {
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    expect((await simulate(t.martin, checkout.id)).status).toBe(403);
    expect((await t.martin.get(`/api/payments/checkouts/${checkout.id}`)).status).toBe(403);
  });

  it('el inquilino paga el saldo por MP', async () => {
    const r = await Reservation.findOne({ tenant: t.data.users.martin._id, date: '2026-11-28' });
    const res = await t.martin.post(`/api/bookings/${r._id}/balance`).send({});
    expect(res.status).toBe(200);
    expect(res.body.checkout).toMatchObject({ amount: 20000, provider: 'simulado' });
    const done = await simulate(t.martin, res.body.checkout.id);
    expect(done.body.reservations[0]).toMatchObject({ paid: 40000, balance: 0 });
    expect(t.ctx.mailer.to('martin@demo.com')[0].subject).toBe(
      'Pago del saldo registrado · Sáb 28/11, 8 a 12 h',
    );
    expect(t.ctx.mailer.to('yanina@demo.com')[0].subject).toBe(
      'Saldo pagado: Martín Ruiz · Sáb 28/11, 8 a 12 h',
    );
  });

  it('el saldo de un turno que ya pasó se puede cobrar: por MP, o en efectivo desde Pagos', async () => {
    const past = (date) =>
      Reservation.create({
        tenant: t.data.users.martin._id,
        box: t.b1,
        date,
        start: H(8),
        end: H(12),
        payType: 'sena',
        method: 'mp',
        total: 40000,
        paid: 20000,
        status: 'confirmada',
        payments: [],
      });
    const [online, cash] = [await past('2026-11-18'), await past('2026-11-19')];
    const before = (await t.yanina.get('/api/stats')).body;
    expect(before.balances.slice(0, 2).map((r) => r.date)).toEqual(['2026-11-18', '2026-11-19']);

    const res = await t.martin.post(`/api/bookings/${online._id}/balance`).send({});
    expect(res.body.checkout).toMatchObject({ amount: 20000 });
    const done = await simulate(t.martin, res.body.checkout.id);
    expect(done.body.reservations[0]).toMatchObject({ paid: 40000, balance: 0 });
    const paid = await t.yanina.post(`/api/bookings/${cash._id}/balance`).send({ method: 'efectivo' });
    expect(paid.body.reservation).toMatchObject({ paid: 40000, balance: 0 });

    const after = (await t.yanina.get('/api/stats')).body;
    expect(after.overdueDebt).toBe(before.overdueDebt - 40000);
    expect(after.balances).toHaveLength(before.balances.length - 2);
  });

  describe('un saldo que ya no se debía se devuelve entero', () => {
    const open = async () => {
      const r = await Reservation.findOne({ tenant: t.data.users.martin._id, date: '2026-11-28' });
      const link = async () => (await t.martin.post(`/api/bookings/${r._id}/balance`).send({})).body.checkout;
      return { r, link };
    };
    const surplus = () => Refund.find({ reason: 'sobrante' });

    it('si la administradora lo cobró en efectivo mientras pagaba', async () => {
      const { r, link } = await open();
      const checkout = await link();
      expect((await t.yanina.post(`/api/bookings/${r._id}/balance`).send({})).status).toBe(200);
      const res = await simulate(t.martin, checkout.id);
      expect(res.body.checkout.status).toBe('saldo_de_mas');
      expect(res.body.reservations[0]).toMatchObject({ paid: 40000, balance: 0 });
      expect(await surplus()).toEqual([expect.objectContaining({ amount: 20000, status: 'hecha' })]);
      const mail = t.ctx.mailer.to('martin@demo.com').find((m) => m.subject === 'Te devolvemos $20.000');
      expect(JSON.stringify(mail)).toContain('el saldo de ese turno ya estaba pagado');
      expect(t.ctx.mailer.to('yanina@demo.com').map((m) => m.subject)).toContain(
        'Saldo pagado de más: Martín Ruiz · Sáb 28/11, 8 a 12 h',
      );
    });

    it('si abrió dos links y pagó los dos, aunque lleguen juntos', async () => {
      const { r, link } = await open();
      const [a, b] = [await link(), await link()];
      const done = await Promise.all([simulate(t.martin, a.id), simulate(t.martin, b.id)]);
      expect(done.map((x) => x.body.checkout.status).sort()).toEqual(['aprobado', 'saldo_de_mas']);
      const fresh = await Reservation.findById(r._id);
      expect(fresh.paid).toBe(40000);
      expect(fresh.payments.filter((p) => p.kind === 'saldo')).toHaveLength(1);
      expect(await surplus()).toHaveLength(1);
    });

    it('si el turno pasó a un consultorio más barato mientras pagaba, el motivo lo dice', async () => {
      const { r, link } = await open();
      const checkout = await link(); // por los $20.000 que faltaban de $40.000
      await Reservation.updateOne({ _id: r._id }, { total: 30000 });
      expect((await simulate(t.martin, checkout.id)).body.checkout.status).toBe('saldo_de_mas');
      expect(await surplus()).toEqual([expect.objectContaining({ amount: 20000, status: 'hecha' })]);
      const mail = t.ctx.mailer.to('martin@demo.com').find((m) => m.subject === 'Te devolvemos $20.000');
      expect(mail.text).toContain('ahora el saldo es otro');
    });

    it('si pasó a uno más caro, el pago vale, pero no le dice que está todo abonado', async () => {
      const { r, link } = await open();
      const checkout = await link(); // por los $20.000 que faltaban de $40.000
      await Reservation.updateOne({ _id: r._id }, { total: 60000 });
      const res = await simulate(t.martin, checkout.id);
      expect(res.body.checkout.status).toBe('aprobado');
      expect(res.body.reservations[0]).toMatchObject({ paid: 40000, balance: 20000 });
      const mail = t.ctx.mailer.to('martin@demo.com').at(-1);
      expect(mail.subject).toBe('Pago del saldo registrado · Sáb 28/11, 8 a 12 h');
      expect(mail.text).toContain('Todavía quedan $20.000 por pagar: el precio del turno cambió.');
      expect(mail.text).not.toContain('Ya está todo abonado');
    });

    it('si la reserva se canceló mientras pagaba', async () => {
      const { r, link } = await open();
      const checkout = await link();
      expect((await t.yanina.post(`/api/bookings/${r._id}/cancel`)).status).toBe(200);
      const res = await simulate(t.martin, checkout.id);
      expect(res.body.checkout.status).toBe('saldo_de_mas');
      expect((await Reservation.findById(r._id)).paid).toBe(20000); // la seña, que va por la cancelación
      expect(await surplus()).toEqual([expect.objectContaining({ amount: 20000 })]);
    });
  });

  it('la admin registra un saldo en efectivo', async () => {
    const r = await Reservation.findOne({ tenant: t.data.users.martin._id, date: '2026-11-28' });
    const res = await t.yanina.post(`/api/bookings/${r._id}/balance`).send({});
    expect(res.body.reservation).toMatchObject({ paid: 40000, balance: 0 });
    expect(res.body.reservation.payments.at(-1)).toMatchObject({
      kind: 'saldo',
      method: 'efectivo',
      amount: 20000,
    });
    expect((await t.yanina.post(`/api/bookings/${r._id}/balance`).send({})).status).toBe(400);
    // Ya no hay transferencias: no se puede registrar un saldo "por transferencia".
    const other = await Reservation.findOne({ tenant: t.data.users.laura._id, date: '2026-12-01' });
    expect(
      (await t.yanina.post(`/api/bookings/${other._id}/balance`).send({ method: 'transfer' })).status,
    ).toBe(400);
  });
});

/* ---------- Mercado Pago real, con un cliente falso que imita la API ---------- */

function fakeMp() {
  const payments = new Map();
  const preferences = [];
  return {
    preferences,
    payments,
    calls: { get: 0 },
    async createPreference(body) {
      preferences.push(body);
      return {
        id: `pref-${preferences.length}`,
        init_point: `https://mp.test/checkout/pref-${preferences.length}`,
      };
    },
    async getPayment(id) {
      this.calls.get++;
      const p = payments.get(String(id));
      if (!p) throw new Error('payment not found');
      return p;
    },
    async searchPayments(ref) {
      return [...payments.values()].filter((p) => p.external_reference === ref);
    },
    pay(checkoutId, { id = '9001', status = 'approved', amount } = {}) {
      payments.set(id, {
        id: Number(id),
        status,
        transaction_amount: amount,
        currency_id: 'ARS',
        external_reference: checkoutId,
      });
      return id;
    },
  };
}

const SECRET = 'clave-secreta-del-webhook';
function signedWebhook(app, dataId, { secret = SECRET, requestId = 'req-1', ts = '1764075600' } = {}) {
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return request(app)
    .post(`/api/payments/mp/webhook?data.id=${dataId}&type=payment`)
    .set('x-signature', `ts=${ts},v1=${v1}`)
    .set('x-request-id', requestId)
    .send({ type: 'payment', action: 'payment.created', data: { id: dataId } });
}

describe('Mercado Pago (Checkout Pro)', () => {
  let t;
  let mp;
  beforeEach(async () => {
    mp = fakeMp();
    t = await prepare({
      mp,
      env: {
        MP_ACCESS_TOKEN: 'TEST-123',
        MP_WEBHOOK_SECRET: SECRET,
        PUBLIC_API_URL: 'https://api.onzari.test',
      },
    });
  });

  it('crea la preferencia con el monto del servidor, el vencimiento y el aviso', async () => {
    const booked = await t.book('laura', { method: 'mp' });
    expect(booked.body.checkout).toMatchObject({
      provider: 'mercadopago',
      url: 'https://mp.test/checkout/pref-1',
    });
    const pref = mp.preferences[0];
    expect(pref.items[0]).toMatchObject({ unit_price: 40000, currency_id: 'ARS', quantity: 1 });
    expect(pref.items[0].title).toBe('Alquiler · Box 2 · Jue 26/11 · 08:00 a 12:00');
    expect(pref.external_reference).toBe(booked.body.checkout.id);
    expect(pref.notification_url).toBe('https://api.onzari.test/api/payments/mp/webhook');
    expect(pref.back_urls.success).toBe(
      `http://localhost:5173/pago/resultado?checkout=${booked.body.checkout.id}`,
    );
    expect(pref.auto_return).toBeUndefined(); // MP no vuelve solo a localhost; en https sí
    expect(pref.expiration_date_to).toBe(new Date(FIXED_NOW.getTime() + 15 * 60 * 1000).toISOString());
    // Sin Rapipago ni Pago Fácil: se acreditan horas después, con el turno ya liberado.
    expect(pref.payment_methods).toEqual({ excluded_payment_types: [{ id: 'ticket' }] });
    // En el resumen de la tarjeta. Mercado Pago acepta hasta 13 letras.
    expect(pref.statement_descriptor).toBe('PUNTO ALMAGRO');
    expect(pref.statement_descriptor.length).toBeLessThanOrEqual(13);
  });

  it('un saldo no tiene apuro: ese sí se puede pagar en efectivo en un kiosco', async () => {
    const r = await Reservation.findOne({ tenant: t.data.users.martin._id, date: '2026-11-28' });
    const res = await t.martin.post(`/api/bookings/${r._id}/balance`).send({});
    expect(res.status).toBe(200);
    expect(mp.preferences[0].payment_methods).toBeUndefined();
    expect(mp.preferences[0].expires).toBeUndefined();
  });

  it('el webhook firmado confirma la reserva consultando el pago en MP', async () => {
    const { checkout, reservations } = (await t.book('laura', { method: 'mp' })).body;
    const paymentId = mp.pay(checkout.id, { amount: 40000 });
    const res = await signedWebhook(t.ctx.app, paymentId);
    expect(res.status).toBe(200);
    const r = await Reservation.findById(reservations[0].id);
    expect(r).toMatchObject({ status: 'confirmada', paid: 40000 });
    expect(r.payments[0].mpPaymentId).toBe(paymentId);
  });

  it('rechaza avisos con firma inválida y no toca nada', async () => {
    const { checkout, reservations } = (await t.book('laura', { method: 'mp' })).body;
    const paymentId = mp.pay(checkout.id, { amount: 40000 });
    const res = await signedWebhook(t.ctx.app, paymentId, { secret: 'otra-clave' });
    expect(res.status).toBe(401);
    expect((await Reservation.findById(reservations[0].id)).status).toBe('pendiente_pago');
    expect(mp.calls.get).toBe(0);
  });

  it('avisos repetidos aplican el pago una sola vez', async () => {
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    const paymentId = mp.pay(checkout.id, { amount: 40000 });
    await Promise.all([signedWebhook(t.ctx.app, paymentId), signedWebhook(t.ctx.app, paymentId)]);
    await signedWebhook(t.ctx.app, paymentId);
    const r = await Reservation.findOne({ tenant: t.data.users.laura._id, date: '2026-11-26' });
    expect(r.paid).toBe(40000);
    expect(t.ctx.mailer.to('laura@demo.com')).toHaveLength(1);
  });

  it('si MP informa un monto menor no confirma y avisa a la admin', async () => {
    const { checkout, reservations } = (await t.book('laura', { method: 'mp' })).body;
    const paymentId = mp.pay(checkout.id, { amount: 100 });
    await signedWebhook(t.ctx.app, paymentId);
    expect((await Checkout.findById(checkout.id)).status).toBe('monto_incorrecto');
    expect((await Reservation.findById(reservations[0].id)).status).toBe('pendiente_pago');
    expect(t.ctx.mailer.to('yanina@demo.com')).toHaveLength(1);
  });

  it('la pantalla de vuelta sincroniza con MP si el aviso no llegó', async () => {
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    mp.pay(checkout.id, { amount: 40000 });
    const res = await t.laura.get(`/api/payments/checkouts/${checkout.id}?sync=1`);
    expect(res.body.checkout.status).toBe('aprobado');
    expect(res.body.reservations[0].status).toBe('confirmada');
  });

  it('sin aviso ni vuelta al sitio, la tarea de cada minuto confirma el pago aprobado', async () => {
    const paid = (await t.book('laura', { method: 'mp' })).body;
    const unpaid = (await t.book('martin', { method: 'mp', start: H(12), end: H(16) })).body;
    mp.pay(paid.checkout.id, { amount: 40000 });
    mp.pay(unpaid.checkout.id, { id: '9002', status: 'rejected', amount: 20000 });
    await t.ctx.services.jobsService.expireHolds();
    expect((await Reservation.findById(paid.reservations[0].id)).status).toBe('confirmada');
    expect((await Checkout.findById(paid.checkout.id)).status).toBe('aprobado');
    expect((await Reservation.findById(unpaid.reservations[0].id)).status).toBe('pendiente_pago');
  });

  it('ignora avisos que no son de pagos y no expone el simulador', async () => {
    const res = await request(t.ctx.app)
      .post('/api/payments/mp/webhook?type=merchant_order&data.id=1')
      .send({});
    expect(res.status).toBe(401); // sin firma
    const { checkout } = (await t.book('laura', { method: 'mp' })).body;
    expect(
      (await t.laura.post(`/api/payments/simulated/${checkout.id}`).send({ approve: true })).status,
    ).toBe(404);
  });
});

describe('utilidades de pago', () => {
  it('valida la firma de MP como indica su documentación', () => {
    const ts = '1704908010';
    const manifest = 'id:123abc;request-id:r-9;ts:1704908010;';
    const v1 = crypto.createHmac('sha256', 's3cr3t').update(manifest).digest('hex');
    expect(
      isValidSignature({
        secret: 's3cr3t',
        signature: `ts=${ts},v1=${v1}`,
        requestId: 'r-9',
        dataId: '123ABC',
      }),
    ).toBe(true);
    expect(
      isValidSignature({
        secret: 's3cr3t',
        signature: `ts=${ts},v1=${v1}`,
        requestId: 'otro',
        dataId: '123abc',
      }),
    ).toBe(false);
    expect(isValidSignature({ secret: 's3cr3t', signature: undefined, requestId: 'r-9', dataId: '1' })).toBe(
      false,
    );
  });

  it('reconoce los tipos de archivo por su contenido', () => {
    expect(detectFileType(PNG).mime).toBe('image/png');
    expect(detectFileType(PDF).mime).toBe('application/pdf');
    expect(detectFileType(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)])).ext).toBe(
      'jpg',
    );
    expect(detectFileType(Buffer.from('GIF89a-no-aceptado'))).toBeNull();
  });
});
