import crypto from 'node:crypto';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import {
  Reservation,
  Refund,
  User,
  Consent,
  Invoice,
  Settings,
  MpAccount,
  Machine,
  Box,
} from '../src/DAO/mongo/models/index.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { sealBackup, openBackup, dumpDatabase } from '../src/services/backup.service.js';

const H = (h) => h * 60;
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]);
const SECRET = 'clave-secreta-del-webhook';

/** Mercado Pago falso con devoluciones (se le puede pedir que falle). */
function fakeMp() {
  const payments = new Map();
  return {
    payments,
    refunds: [],
    failRefunds: false,
    async createPreference() {
      return { id: 'pref-1', init_point: 'https://mp.test/checkout' };
    },
    async getPayment(id) {
      return payments.get(String(id));
    },
    async searchPayments(ref) {
      return [...payments.values()].filter((p) => p.external_reference === ref);
    },
    async refundPayment(paymentId, amount, key) {
      if (this.failRefunds) throw new Error('Saldo insuficiente en la cuenta');
      this.refunds.push({ paymentId, amount, key });
      return { id: `ref-${this.refunds.length}`, status: 'approved' };
    },
    pay(checkoutId, amount, id = '9001') {
      payments.set(id, {
        id: Number(id),
        status: 'approved',
        transaction_amount: amount,
        currency_id: 'ARS',
        external_reference: checkoutId,
      });
      return id;
    },
  };
}

function webhook(app, dataId) {
  const ts = '1764075600';
  const requestId = `req-${dataId}`;
  const v1 = crypto
    .createHmac('sha256', SECRET)
    .update(`id:${dataId};request-id:${requestId};ts:${ts};`)
    .digest('hex');
  return request(app)
    .post(`/api/payments/mp/webhook?data.id=${dataId}&type=payment`)
    .set('x-signature', `ts=${ts},v1=${v1}`)
    .set('x-request-id', requestId)
    .send({});
}

async function prepare({ env = {}, mp = null, arca } = {}) {
  const ctx = makeApp(env, { mp, arca });
  const data = await seed();
  const [b1, b2, b3] = data.boxes.map((b) => String(b._id));
  const laura = await loginAs(ctx.app, 'laura');
  const martin = await loginAs(ctx.app, 'martin');
  const yanina = await loginAs(ctx.app, 'yanina');
  const book = (agent, over = {}) =>
    agent.post('/api/bookings').send({
      boxId: b2,
      dates: ['2026-11-26'],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
      ...over,
    });
  const confirm = (id, paid) =>
    Reservation.updateOne({ _id: id }, { status: 'confirmada', paid, holdUntil: null });
  return { ctx, data, b1, b2, b3, laura, martin, yanina, book, confirm };
}

describe('precios y máquinas', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('cada consultorio tiene su precio, igual para todas (en la agenda y al reservar)', async () => {
    const set = await t.yanina.patch(`/api/boxes/${t.b2}`).send({ pricePerHour: 9000 });
    expect(set.status).toBe(200);
    expect(set.body.box.pricePerHour).toBe(9000);
    for (const pricePerHour of [null, 0])
      expect((await t.yanina.patch(`/api/boxes/${t.b2}`).send({ pricePerHour })).status).toBe(400);

    const free = (agenda, box) =>
      agenda.days[0].boxes[box].find((i) => i.kind === 'libre' && i.start === H(8));
    // Lo que tenían guardado de cuando el precio dependía de la profesión ya no cuenta ni se muestra.
    await User.collection.updateOne(
      { _id: t.data.users.laura._id },
      { $set: { category: t.data.users.laura._id } },
    );
    const mine = (await t.laura.get('/api/agenda?from=2026-11-26&to=2026-11-26')).body;
    expect(free(mine, t.b2).price).toBe(36000); // 4 h × $ 9.000
    expect(free(mine, t.b3).price).toBe(40000); // todavía sin precio: el general
    expect(mine.boxes.find((b) => b.id === t.b2).pricePerHour).toBe(9000);
    expect((await t.laura.get('/api/auth/me')).body.user).not.toHaveProperty('category');
    const admin = (await t.yanina.get('/api/agenda?from=2026-11-28&to=2026-11-28')).body;
    expect(free(admin, t.b2).price).toBe(36000);
    expect(free(admin, t.b1).price).toBe(40000);

    const res = await t.book(t.laura);
    expect(res.body.reservations[0]).toMatchObject({ total: 36000, pricePerHour: 9000 });
    const martin = await t.book(t.martin, { start: H(12), end: H(16) });
    expect(martin.body.reservations[0]).toMatchObject({ total: 36000, pricePerHour: 9000 });
    // Y lo mismo si la reserva la carga la administradora.
    const byAdmin = await t.yanina.post('/api/bookings/admin').send({
      tenantId: String(t.data.users.sofia._id),
      boxId: t.b2,
      date: '2026-11-26',
      start: H(16),
      end: H(20),
      charge: 'nada',
    });
    expect(byAdmin.status).toBe(201);
    expect(byAdmin.body.reservation).toMatchObject({ total: 36000, pricePerHour: 9000 });

    // Si el precio cambió mientras elegía, no se le cobra otra cosa que la que vio.
    const stale = await t.book(t.laura, { dates: ['2026-11-27'], total: 24000 });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: 'PRICE_CHANGED', details: { price: 36000 } });
    const oldDeposit = await t.book(t.laura, {
      dates: ['2026-11-27'],
      payType: 'sena',
      total: 36000,
      deposit: 9000,
    });
    expect(oldDeposit.body.error).toMatchObject({ code: 'PRICE_CHANGED', details: { price: 36000 } });
    expect(oldDeposit.body.error.message).toMatch(/La seña cambió recién: ahora es de \$ ?18\.000 por turno/);
    const again = await t.book(t.martin, { dates: ['2026-12-03'], total: 36000 });
    expect(again.status, JSON.stringify(again.body)).toBe(201);

    // Una reserva ya hecha queda con el precio que tenía.
    await t.yanina.patch(`/api/boxes/${t.b2}`).send({ pricePerHour: 12000 });
    const kept = (await t.laura.get(`/api/bookings/${res.body.reservations[0].id}`)).body.reservation;
    expect(kept).toMatchObject({ total: 36000, pricePerHour: 9000 });
  });

  it('guarda y valida el domicilio fiscal del perfil', async () => {
    const url = `/api/users/${t.data.users.laura._id}/profile`;
    // category: la manda una pestaña abierta con la versión anterior; no molesta.
    expect((await t.yanina.patch(url).send({ address: ' Calle 123 ', category: 'x' })).status).toBe(200);
    expect((await User.findById(t.data.users.laura._id)).address).toBe('Calle 123');
    expect((await t.yanina.patch(url).send({ address: '  ' })).status).toBe(400);
  });

  it('la administradora puede ver la página como un profesional, sin tocar nada', async () => {
    const users = await User.countDocuments();
    const like = (agent, method, path) => agent[method](path).set('X-Vista', 'profesional');
    const DAY = '/api/agenda?from=2026-11-26&to=2026-11-26';
    expect((await t.book(t.laura)).status).toBe(201);

    const { user } = (await like(t.yanina, 'get', '/api/auth/session')).body;
    expect(user).toMatchObject({ role: 'tenant', status: 'aprobado', preview: true });
    const seen = await like(t.yanina, 'get', DAY);
    expect(JSON.stringify(seen.body)).not.toMatch(/Laura/); // no ve quién reservó, igual que un profesional
    expect((await like(t.yanina, 'get', '/api/bookings/mine')).body.reservations).toEqual([]);

    // Lo de la administración no se ve, y no se puede reservar ni cambiar nada
    expect((await like(t.yanina, 'get', '/api/users')).status).toBe(403);
    expect((await like(t.yanina, 'patch', '/api/settings').send({ cancelDays: 1 })).status).toBe(403);
    const tried = await like(t.yanina, 'post', '/api/bookings').send({});
    expect(tried.status).toBe(403);
    expect(tried.body.error.message).toMatch(/no se reserva ni se cambia nada/);
    expect(await User.countDocuments()).toBe(users);

    // A un profesional ese pedido no le cambia nada
    const laura = (await like(t.laura, 'get', '/api/auth/session')).body.user;
    expect(laura.email).toBe('laura@demo.com');
    expect(laura).not.toHaveProperty('preview');
    expect((await t.yanina.get('/api/auth/session')).body.user.role).toBe('admin');
  });

  it('las máquinas se suman al precio y no pueden estar en dos reservas a la vez', async () => {
    const machine = await Machine.findOne({ name: 'Radiofrecuencia' });
    const avail = (await t.laura.get('/api/catalog/machines/availability?date=2026-11-26&start=480&end=720'))
      .body.machines;
    expect(avail.find((m) => m.name === 'Radiofrecuencia').available).toBe(true);
    const res = await t.book(t.laura, { machineIds: [String(machine._id)], service: 'Limpieza facial' });
    expect(res.status).toBe(201);
    expect(res.body.reservations[0]).toMatchObject({ total: 40000 + 4 * 3000, service: 'Limpieza facial' });
    const other = await t.book(t.martin, { boxId: t.b3, machineIds: [String(machine._id)] });
    expect(other.status).toBe(409);
    expect(other.body.error.message).toMatch(/«Radiofrecuencia» ya está reservado/);
  });

  describe('fotos de consultorios y máquinas', () => {
    const photos = (kind, id) => `/api/catalog/${kind}/${id}/photos`;
    const add = (kind, id, file = PNG, who = t.yanina) =>
      who.post(photos(kind, id)).attach('file', file, 'x.png');

    it('son varias por box: se ven en orden, se elige la primera y se quitan de a una', async () => {
      const url = photos('boxes', t.b1);
      for (let i = 0; i < 3; i++) expect((await add('boxes', t.b1)).status).toBe(200);
      const seen = async () => (await t.laura.get('/api/boxes')).body.boxes.find((b) => b.id === t.b1).photos;
      const [a, b, c] = await seen();
      expect(new Set([a, b, c]).size).toBe(3);

      expect((await t.yanina.post(`${url}/${c}/first`)).body.item.photos).toEqual([c, a, b]);
      expect((await t.yanina.delete(`${url}/${a}`)).body.item.photos).toEqual([c, b]);
      expect(await seen()).toEqual([c, b]);
      expect((await t.laura.get(`${url}/${a}`)).status).toBe(404);
      expect((await t.yanina.delete(`${url}/${a}`)).body.error.message).toBe('Esa foto ya no está.');
    });

    it('las ve cualquiera con sesión, y el navegador las guarda', async () => {
      const { item } = (await add('boxes', t.b1)).body;
      const url = `${photos('boxes', t.b1)}/${item.photos[0]}`;
      const seen = await t.laura.get(url);
      expect(seen.status).toBe(200);
      expect(seen.headers['content-type']).toMatch(/image\/png/);
      expect(seen.headers['cache-control']).toBe('private, max-age=31536000, immutable');
      expect(seen.body.equals(PNG)).toBe(true);
      expect((await request(t.ctx.app).get(url)).status).toBe(401);
    });

    it('entran hasta 8, y solo imágenes', async () => {
      const machine = await Machine.create({ name: 'Láser', pricePerHour: 3000 });
      const pdf = await add('machines', machine._id, Buffer.from('%PDF-1.7 hola mundo'));
      expect(pdf.body.error.message).toBe('La foto tiene que ser JPG, PNG o WEBP.');
      expect((await t.yanina.post(photos('machines', machine._id))).body.error.message).toBe(
        'Elegí una foto.',
      );
      for (let i = 0; i < 8; i++) expect((await add('machines', machine._id)).status).toBe(200);
      const extra = await add('machines', machine._id);
      expect(extra.status).toBe(409);
      expect(extra.body.error.message).toMatch(/hasta 8 fotos/);
      const { machines } = (await t.laura.get('/api/catalog/machines')).body;
      expect(machines.find((m) => m.name === 'Láser').photos).toHaveLength(8);
    });

    it('la que ya estaba cargada, de cuando era una sola, pasa a ser la primera de la lista', async () => {
      const old = `fotos/boxes/${t.b1}-ab12cd34.png`;
      await t.ctx.storage.put(old, PNG, 'image/png');
      await Box.updateOne(
        { _id: t.b1 },
        { $set: { photo: { key: old, mime: 'image/png' } }, $unset: { photos: 1 } },
      );
      const box = async () => (await t.laura.get('/api/boxes')).body.boxes.find((b) => b.id === t.b1);
      expect(await box()).toMatchObject({ photos: ['ab12cd34'], hasPhoto: true });
      expect(await box()).not.toHaveProperty('photo'); // dónde está guardada no sale
      expect((await t.laura.get(`${photos('boxes', t.b1)}/ab12cd34`)).body.equals(PNG)).toBe(true);
      // Las páginas que quedaron abiertas con la versión anterior la piden así.
      expect((await t.laura.get(`/api/catalog/boxes/${t.b1}/photo`)).body.equals(PNG)).toBe(true);

      const { item } = (await add('boxes', t.b1)).body;
      expect(item.photos).toEqual(['ab12cd34', expect.stringMatching(/^[0-9a-f]{8}$/)]);
      for (const id of item.photos) await t.yanina.delete(`${photos('boxes', t.b1)}/${id}`);
      expect(await box()).toMatchObject({ photos: [], hasPhoto: false });
      expect((await t.laura.get(`/api/catalog/boxes/${t.b1}/photo`)).status).toBe(404);
    });

    it('las cambia solo la administradora', async () => {
      const { item } = (await add('boxes', t.b1)).body;
      const url = `${photos('boxes', t.b1)}/${item.photos[0]}`;
      expect((await add('boxes', t.b1, PNG, t.laura)).status).toBe(403);
      expect((await t.laura.post(`${url}/first`)).status).toBe(403);
      expect((await t.laura.delete(url)).status).toBe(403);
      expect((await t.laura.get(url)).status).toBe(200);
    });
  });
});

describe('reglas de reserva configurables', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('no se reserva más allá de las semanas permitidas (y la agenda lo marca)', async () => {
    await t.yanina.patch('/api/settings').send({ bookingWeeksAhead: 1 });
    const far = await t.book(t.laura, { dates: ['2026-12-10'] });
    expect(far.status).toBe(400);
    expect(far.body.error.message).toMatch(/Todavía no se puede reservar tan adelante/);
    const agenda = (await t.laura.get('/api/agenda?from=2026-12-10&to=2026-12-10')).body;
    expect(agenda.days[0].boxes[t.b2].find((i) => i.kind === 'libre').locked).toBe(true);
  });

  it('el plazo para pagar sale de los ajustes', async () => {
    await t.yanina.patch('/api/settings').send({ payWindowMin: 30 });
    const r = (await t.book(t.laura)).body.reservations[0];
    expect(new Date(r.holdUntil).getTime() - FIXED_NOW.getTime()).toBe(30 * 60 * 1000);
  });

  it('con tope 0, mientras deba un turno señado no reserva otro (ni pagándolo entero)', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id }); // sin lo que debe en los datos de ejemplo
    await t.yanina.patch('/api/settings').send({ maxBalances: 0 });
    const first = (await t.book(t.laura, { payType: 'sena' })).body.reservations[0];
    await t.confirm(first.id, 20000);
    const again = await t.book(t.laura, { boxId: t.b3, payType: 'total' });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toMatch(/sin terminar de pagar/);
  });

  it('con tope N, al llegar al tope se puede reservar pagando el total', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id }); // sin lo que debe en los datos de ejemplo
    await t.yanina.patch('/api/settings').send({ maxBalances: 1 });
    const first = (await t.book(t.laura, { payType: 'sena' })).body.reservations[0];
    await t.confirm(first.id, 20000);
    expect((await t.book(t.laura, { boxId: t.b3, payType: 'sena' })).status).toBe(409);
    expect((await t.book(t.laura, { boxId: t.b3, payType: 'total' })).status).toBe(201);
  });

  it('con tope N, varios turnos juntos con seña que se pasan del tope: pide pagar el total', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id }); // sin lo que debe en los datos de ejemplo
    await t.yanina.patch('/api/settings').send({ maxBalances: 3 });
    const dates = ['2026-11-30', '2026-12-01', '2026-12-07', '2026-12-08'];
    const res = await t.book(t.laura, { dates, payType: 'sena' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      'Con seña podés tener hasta 3 turnos con saldo pendiente. Para reservar estos 4 juntos, pagá el total.',
    );
  });

  it('con tope, un saldo de un turno que ya pasó frena todo', async () => {
    await t.yanina.patch('/api/settings').send({ maxBalances: 3 });
    await Reservation.create({
      tenant: t.data.users.laura._id,
      box: t.b1,
      date: '2026-11-20',
      start: H(8),
      end: H(12),
      payType: 'sena',
      method: 'mp',
      total: 40000,
      paid: 20000,
      status: 'confirmada',
      payments: [],
    });
    const res = await t.book(t.laura, { payType: 'total' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/ya pasó sin pagar/);
  });

  // Ocho y siete días libres del box 2 de 8 a 12 (cada turno de Laura cuesta $40.000).
  const EIGHT = [
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
    '2026-12-07',
    '2026-12-09',
  ];
  const SEVEN = [
    '2026-12-10',
    '2026-12-11',
    '2026-12-12',
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
  ];

  it('con seña se reserva cualquier monto: el tope de antes ya no corre, aunque haya quedado guardado', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id }); // sin lo que debe en los datos de ejemplo
    await Settings.collection.updateOne({ key: 'main' }, { $set: { depositCap: 100000 } });
    // Una pestaña con la versión anterior lo sigue mandando: se guarda lo demás.
    const saved = await t.yanina.patch('/api/settings').send({ depositCap: 50000, cancelDays: 5 });
    expect(saved.status).toBe(200);
    expect(saved.body.settings).toMatchObject({ cancelDays: 5 });
    expect((await t.laura.get('/api/settings')).body.settings).not.toHaveProperty('depositCap');
    const res = await t.book(t.laura, { dates: EIGHT, payType: 'sena' }); // $320.000
    expect(res.status).toBe(201);
    expect(res.body.amountDue).toBe(160000); // la seña del 50 %
  });

  it('la seña, desde los turnos juntos que elija la administradora: con menos, se paga el total', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id }); // sin lo que debe en los datos de ejemplo
    const sena = (dates, extra) => t.book(t.laura, { dates, payType: 'sena', ...extra });
    expect((await t.laura.get('/api/settings')).body.settings.depositFrom).toBe(1); // al empezar, siempre
    for (const bad of [0, 1.5, 29, '4'])
      expect((await t.yanina.patch('/api/settings').send({ depositFrom: bad })).status).toBe(400);
    expect((await t.laura.patch('/api/settings').send({ depositFrom: 1 })).status).toBe(403);
    await t.yanina.patch('/api/settings').send({ depositFrom: 4 });

    const one = await sena(['2026-11-30']);
    expect(one.status).toBe(409);
    expect(one.body.error.code).toBe('DEPOSIT_NOT_ALLOWED');
    expect(one.body.error.message).toBe(
      'Con seña se reservan 4 turnos o más juntos. Para reservar este, pagá el total.',
    );
    // Tres lunes: el cuarto está libre y no lo eligió.
    const three = await sena(['2026-11-30', '2026-12-07', '2026-12-14']);
    expect(three.status).toBe(409);
    expect(three.body.error.message).toMatch(/Para reservar estos 3, pagá el total/);
    expect(await Reservation.countDocuments({ tenant: t.data.users.laura._id })).toBe(0);

    // El total, siempre.
    expect((await t.book(t.laura, { dates: ['2026-11-30'], payType: 'total' })).status).toBe(201);
    // Cuatro martes, pero el 8/12 es feriado y se saltea: cuenta igual, porque no lo dejó afuera ella.
    const tuesdays = await sena(['2026-12-01', '2026-12-15', '2026-12-22']);
    expect(tuesdays.status).toBe(201);
    expect(tuesdays.body.amountDue).toBe(60000); // la mitad de 3 × $40.000
  });

  it('con la seña para varios juntos, esos cuentan como un solo saldo pendiente', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    const four = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'];
    const thursdays = ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24'];
    // «Hasta pagar no reserva otro»: las cuatro juntas sí; otra, no.
    await t.yanina.patch('/api/settings').send({ depositFrom: 4, maxBalances: 0 });
    const booked = await t.book(t.laura, { dates: four, payType: 'sena' });
    expect(booked.status).toBe(201);
    for (const r of booked.body.reservations) await t.confirm(r.id, 20000);
    const another = await t.book(t.laura, { dates: thursdays, payType: 'total' });
    expect(another.status).toBe(409);
    expect(another.body.error.message).toMatch(/sin terminar de pagar/);
    // Hasta una reserva con saldo: la segunda, completa.
    await t.yanina.patch('/api/settings').send({ maxBalances: 1 });
    const second = await t.book(t.laura, { dates: thursdays, payType: 'sena' });
    expect(second.status).toBe(409);
    expect(second.body.error.message).toMatch(/hasta 1 reserva con saldo pendiente \(ya tenés 1\)/);
    await t.yanina.patch('/api/settings').send({ maxBalances: 2 });
    expect((await t.book(t.laura, { dates: thursdays, payType: 'sena' })).status).toBe(201);
  });

  it('si cancela algunos antes de pagarlos y no alcanzan para la seña, los que quedan se pagan enteros', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    await t.yanina.patch('/api/settings').send({ depositFrom: 3 });
    const four = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'];
    const booked = (await t.book(t.laura, { dates: four, payType: 'sena' })).body.reservations;
    const due = async (r) => (await t.laura.post(`/api/bookings/${r.id}/checkout`)).body.checkout.amount;
    const preview = async (r) => (await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body;
    const cancel = (who, r) => who.post(`/api/bookings/${r.id}/cancel`);
    expect(await due(booked[0])).toBe(80000); // cuatro señas

    // Quedan tres: alcanza.
    expect(await preview(booked[3])).not.toHaveProperty('note');
    await cancel(t.laura, booked[3]);
    expect(await due(booked[0])).toBe(60000);
    // Con dos ya no: se le avisa antes, y esos se pagan enteros.
    expect((await preview(booked[2])).note).toBe(
      'Los otros 2 turnos que reservaste con este los vas a tener que pagar completos: con seña se reservan 3 o más juntos.',
    );
    await cancel(t.laura, booked[2]);
    expect(await due(booked[0])).toBe(80000); // 2 × $40.000
    await cancel(t.laura, booked[1]);
    expect(await due(booked[0])).toBe(40000);
  });

  it('si cancela dos a la vez desde dos pantallas, tampoco queda seña para menos', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    await t.yanina.patch('/api/settings').send({ depositFrom: 3 });
    const four = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'];
    const booked = (await t.book(t.laura, { dates: four, payType: 'sena' })).body.reservations;
    await Promise.all(booked.slice(2).map((r) => t.laura.post(`/api/bookings/${r.id}/cancel`)));
    const left = await Reservation.find({ tenant: t.data.users.laura._id, status: 'pendiente_pago' });
    expect(left.map((r) => r.payType)).toEqual(['total', 'total']);
  });

  it('si fijó menos porque había semanas ocupadas, o si cancela la administradora, la seña sigue', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    await t.yanina.patch('/api/settings').send({ depositFrom: 4 });
    // Cuatro martes menos el feriado del 8/12: reservó tres.
    const dates = ['2026-12-01', '2026-12-15', '2026-12-22'];
    const booked = (await t.book(t.laura, { dates, payType: 'sena' })).body.reservations;
    await t.yanina.post(`/api/bookings/${booked[2].id}/cancel`);
    const due = await t.laura.post(`/api/bookings/${booked[0].id}/checkout`);
    expect(due.body.checkout.amount).toBe(40000); // dos señas
    await t.laura.post(`/api/bookings/${booked[1].id}/cancel`);
    expect((await t.laura.post(`/api/bookings/${booked[0].id}/checkout`)).body.checkout.amount).toBe(40000); // uno entero
  });

  it('si la única semana libre es una, se paga como un turno suelto', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    await t.yanina.patch('/api/settings').send({ depositFrom: 4 });
    for (const date of ['2026-12-07', '2026-12-14', '2026-12-21'])
      await t.yanina.post('/api/agenda/blocks').send({ boxId: t.b2, date, start: H(8), end: H(12) });
    expect((await t.book(t.laura, { dates: ['2026-11-30'], payType: 'sena' })).status).toBe(409);
  });

  it('sin seña (nunca), todo se paga completo y la política no la nombra', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    await t.yanina.patch('/api/settings').send({ depositFrom: null });
    const res = await t.book(t.laura, { dates: SEVEN, payType: 'sena' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Las reservas se pagan completas. Para reservar, pagá el total.');
    const r = (await t.book(t.laura, { dates: ['2026-12-10'], payType: 'total' })).body.reservations[0];
    await t.confirm(r.id, 40000);
    const { policy } = (await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body;
    expect(policy.join(' ')).not.toMatch(/seña/);
  });

  it('sin seña, «la seña no se devuelve» no le retiene nada a quien pagó el total; a quien la dejó antes, sí', async () => {
    await Reservation.deleteMany({ tenant: t.data.users.laura._id });
    await t.yanina.patch('/api/settings').send({ depositNonRefundable: true });
    const before = (await t.book(t.laura, { dates: ['2026-12-11'], payType: 'sena' })).body.reservations[0];
    await t.confirm(before.id, 20000);
    await t.yanina.patch('/api/settings').send({ depositFrom: null });
    const r = (await t.book(t.laura, { dates: ['2026-12-10'], payType: 'total' })).body.reservations[0];
    await t.confirm(r.id, 40000);
    const preview = async (id) => (await t.laura.get(`/api/bookings/${id}/refund-preview`)).body;
    expect(await preview(r.id)).toMatchObject({ amount: 40000 });
    const old = await preview(before.id);
    expect(old.amount).toBe(0);
    expect(old.policy[0]).toBe(
      'La seña (el 50% de cada turno) no se devuelve en ningún caso, aunque pagues el total.',
    );
  });

  it('sin seña, a quien le cargaron el turno sin cobrar y lo pagó entero se le devuelve todo', async () => {
    await t.yanina.patch('/api/settings').send({ depositFrom: null, depositNonRefundable: true });
    const { reservation: r } = (
      await t.yanina.post('/api/bookings/admin').send({
        tenantId: String(t.data.users.laura._id),
        boxId: t.b2,
        date: '2026-12-10',
        start: H(8),
        end: H(12),
        charge: 'nada',
      })
    ).body;
    await t.yanina.post(`/api/bookings/${r.id}/balance`).send({});
    const preview = async () => (await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body;
    expect(await preview()).toMatchObject({ amount: 40000 });
    expect((await preview()).policy.join(' ')).not.toMatch(/seña/);
    // Y con menos días, lo mismo que a cualquiera que pagó el total.
    await t.yanina.patch('/api/settings').send({ cancelDays: 30, lateRefundPct: 0 });
    const late = await preview();
    expect(late.amount).toBe(0);
    expect(late.rule).not.toMatch(/seña/);
  });

  it('"la seña no se devuelve": al cancelar se devuelve solo lo pagado de más', async () => {
    await t.yanina.patch('/api/settings').send({ depositNonRefundable: true });
    const r = (await t.book(t.laura, { dates: ['2026-12-10'], payType: 'total' })).body.reservations[0];
    await t.confirm(r.id, 40000);
    const preview = (await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body;
    expect(preview.amount).toBe(20000); // 40.000 menos la seña del 50 %
    expect(preview.rule).toMatch(/la seña, que no se devuelve/);
  });
});

describe('cambiar un turno de día', () => {
  let t;
  let r;
  beforeEach(async () => {
    t = await prepare();
    r = (await t.book(t.laura, { dates: ['2026-12-03'] })).body.reservations[0];
    await t.confirm(r.id, 40000);
  });

  it('la profesional lo mueve una vez; lo pagado sigue valiendo y se enteran las dos', async () => {
    const res = await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-04', start: H(8), end: H(12) });
    expect(res.status).toBe(200);
    expect(res.body.reservation).toMatchObject({ date: '2026-12-04', paid: 40000, rescheduleCount: 1 });
    expect(
      t.ctx.mailer.to('yanina@demo.com').some((m) => /^Cambio de día: Laura Gómez/.test(m.subject)),
    ).toBe(true);
    const again = await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-05', start: H(8), end: H(12) });
    expect(again.status).toBe(400);
    expect(again.body.error.message).toBe('Ese turno ya lo cambiaste de día.');
    // La administradora lo puede mover igual, sin gastarle el cambio.
    const admin = await t.yanina
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b3, date: '2026-12-05', start: H(8), end: H(12) });
    expect(admin.status).toBe(200);
    expect(admin.body.reservation.rescheduleCount).toBe(1);
  });

  it('pide la misma duración, un horario libre y respetar los días de anticipación', async () => {
    const longer = await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-04', start: H(8), end: H(16) });
    expect(longer.body.error.message).toMatch(/durar lo mismo/);
    await t.yanina.patch('/api/settings').send({ rescheduleDaysBefore: 10 });
    const late = await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-04', start: H(8), end: H(12) });
    expect(late.body.error.message).toMatch(/Ya es tarde/);
    await t.yanina.patch('/api/settings').send({ rescheduleMax: 0 });
    const off = await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-04', start: H(8), end: H(12) });
    expect(off.body.error.message).toMatch(/no se cambian de día/);
  });

  it('la profesional no se cambia de consultorio, ni a uno que sale igual o menos; la administradora sí la puede pasar', async () => {
    // Laura reservó el box 2 a $ 10.000 la hora: el 1 sale lo mismo y el 3, menos.
    await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 5000 });
    const to = (boxId, date) => ({ boxId, date, start: H(8), end: H(12) });
    for (const boxId of [t.b1, t.b3]) {
      const other = await t.laura.post(`/api/bookings/${r.id}/reschedule`).send(to(boxId, '2026-12-04'));
      expect(other.status).toBe(400);
      expect(other.body.error.message).toBe(
        'El cambio es dentro del mismo consultorio que reservaste. Si necesitás otro, pedíselo a la administración.',
      );
    }
    const admin = await t.yanina
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ ...to(t.b3, '2026-12-04'), newTotal: 20000, requested: true });
    expect(admin.status).toBe(200);
    expect(admin.body.reservation).toMatchObject({ paid: 20000, rescheduleCount: 0 });
    // Desde ahí, su box es el 3: se mueve en ese y no vuelve sola al 2.
    const back = await t.laura.post(`/api/bookings/${r.id}/reschedule`).send(to(t.b2, '2026-12-05'));
    expect(back.status).toBe(400);
    const same = await t.laura.post(`/api/bookings/${r.id}/reschedule`).send(to(t.b3, '2026-12-05'));
    expect(same.status).toBe(200);
    expect(same.body.reservation).toMatchObject({ date: '2026-12-05', paid: 20000 });
  });

  it('en su mismo consultorio se mueve aunque ahora salga más caro: lo pagado sigue valiendo', async () => {
    await t.yanina.patch(`/api/boxes/${t.b2}`).send({ pricePerHour: 20000 });
    const res = await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-04', start: H(8), end: H(12) });
    expect(res.status).toBe(200);
    expect(res.body.reservation).toMatchObject({ date: '2026-12-04', paid: 40000, total: 40000 });
  });

  describe('al pasarlo la administradora a un consultorio de otro precio', () => {
    const to = (boxId, extra = {}) => ({ boxId, date: '2026-12-04', start: H(8), end: H(12), ...extra });
    const move = (who, body) => who.post(`/api/bookings/${r.id}/reschedule`).send(body);
    const lastMail = () => t.ctx.mailer.to('laura@demo.com').at(-1).text;

    it('ve cuánto sale en cada consultorio; la profesional no', async () => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 15000 });
      const res = await t.yanina.get(`/api/bookings/${r.id}/box-prices`);
      expect(res.body.prices).toEqual({ [t.b1]: 40000, [t.b2]: 40000, [t.b3]: 60000 });
      expect((await t.laura.get(`/api/bookings/${r.id}/box-prices`)).status).toBe(403);
    });

    it('a uno más caro no se le cobra de más: queda el precio que tenía', async () => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 15000 });
      const res = await move(t.yanina, to(t.b3));
      expect(res.body.reservation).toMatchObject({ total: 40000, paid: 40000, balance: 0 });
      expect(res.body.reservation.reschedules[0].price).toBeUndefined();
      expect(lastMail()).toMatch(/Lo que pagaste sigue valiendo\. El precio del turno no cambia\./);
      expect(await Refund.countDocuments()).toBe(0);
    });

    it('a uno más caro porque lo pidió ella, queda la diferencia como saldo y se le avisa', async () => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 15000 });
      const res = await move(t.yanina, to(t.b3, { newTotal: 60000 }));
      expect(res.status).toBe(200);
      expect(res.body.reservation).toMatchObject({
        total: 60000,
        pricePerHour: 15000,
        paid: 40000,
        balance: 20000,
      });
      expect(res.body.reservation.reschedules[0]).toMatchObject({
        from: { box: t.b2 },
        price: { from: 40000, to: 60000 },
      });
      expect(lastMail()).toMatch(/pasó de \$40\.000 a \$60\.000: quedan \$20\.000 por pagar/);
      // Cancela con menos de 7 días sin pagar la diferencia: el 50 % es de lo que pagó.
      t.ctx.setNow(new Date('2026-12-01T13:00:00Z'));
      expect((await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body.amount).toBe(20000);
    });

    it('a uno más barato baja de precio y se devuelve lo que pagó de más', async () => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 7500 });
      const res = await move(t.yanina, to(t.b3, { newTotal: 30000 }));
      expect(res.status).toBe(200);
      expect(res.body.reservation).toMatchObject({
        total: 30000,
        pricePerHour: 7500,
        paid: 30000,
        balance: 0,
      });
      expect(res.body.reservation.reschedules[0].price).toEqual({ from: 40000, to: 30000, refund: 10000 });
      expect(lastMail()).toMatch(/pasó de \$40\.000 a \$30\.000: te devolvemos \$10\.000/);
      // Lo había pagado en efectivo: queda en Pagos para que se lo devuelva ella.
      const [refund] = (await t.yanina.get('/api/refunds')).body.refunds;
      expect(refund).toMatchObject({ amount: 10000, reason: 'cambio_box', method: 'manual' });
      expect((await t.yanina.post(`/api/refunds/${refund.id}/done`)).body.refund.status).toBe('hecha');
      expect((await Reservation.findById(r.id)).status).toBe('confirmada');
    });

    it('a uno más barato con solo la seña no hay devolución: debe menos', async () => {
      await t.confirm(r.id, 20000);
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 7500 });
      const res = await move(t.yanina, to(t.b3, { newTotal: 30000 }));
      expect(res.body.reservation).toMatchObject({ total: 30000, paid: 20000, balance: 10000 });
      expect(await Refund.countDocuments()).toBe(0);
      expect(lastMail()).toMatch(/quedan \$10\.000 por pagar/);
    });

    it('si dos pedidos llegan juntos, se devuelve una sola vez', async () => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 7500 });
      const body = to(t.b3, { newTotal: 30000 });
      const both = await Promise.all([move(t.yanina, body), move(t.yanina, body)]);
      expect(both.filter((x) => x.status === 200)).toHaveLength(1);
      expect(await Refund.find()).toEqual([expect.objectContaining({ amount: 10000 })]);
      expect(await Reservation.findById(r.id)).toMatchObject({ paid: 30000, total: 30000 });
    });

    it('rechaza un precio que ella no vio, y el que mande la profesional', async () => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 15000 });
      const old = await move(t.yanina, to(t.b3, { newTotal: 50000 }));
      expect(old.status).toBe(409);
      expect(old.body.error.message).toMatch(/cambió mientras elegías/);
      // Bajó de precio y el pedido no lo sabe: no se mueve plata sin que ella la vea.
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 5000 });
      const unseen = await move(t.yanina, to(t.b3));
      expect(unseen.status).toBe(409);
      expect(unseen.body.error.message).toMatch(/sale menos \(\$20\.000\)/);
      expect((await move(t.yanina, to(t.b2, { newTotal: 40000 }))).status).toBe(400);
      expect((await move(t.laura, to(t.b2, { newTotal: 1 }))).status).toBe(403);
      const same = (await t.laura.get(`/api/bookings/${r.id}`)).body.reservation;
      expect(same).toMatchObject({ date: '2026-12-03', total: 40000, paid: 40000 });
      expect(await Refund.countDocuments()).toBe(0);
    });
  });

  describe('si la pasan de consultorio por un imprevisto, dice si le sirve', () => {
    const to = (boxId, extra = {}) => ({ boxId, date: '2026-12-03', start: H(8), end: H(12), ...extra });
    const move = (who, body) => who.post(`/api/bookings/${r.id}/reschedule`).send(body);
    const confirmIt = (who, at) => who.post(`/api/bookings/${r.id}/box-change/confirm`).send({ at });
    const get = async (who = t.laura) => (await who.get(`/api/bookings/${r.id}`)).body.reservation;
    const mails = (who) => t.ctx.mailer.to(`${who}@demo.com`);
    const price = (box, pricePerHour) => t.yanina.patch(`/api/boxes/${box}`).send({ pricePerHour });
    const waiting = async () => (await t.yanina.get('/api/stats')).body.boxChanges.map((x) => x.id);

    it('le llega un mail con el link y Yanina ve que falta la respuesta', async () => {
      await price(t.b3, 15000);
      const res = await move(t.yanina, to(t.b3));
      expect(res.body.reservation).toMatchObject({ total: 40000, needsAnswer: true });
      const mail = mails('laura').at(-1);
      expect(mail.subject).toMatch(/^Te cambiamos de consultorio, ¿te sirve\?/);
      expect(mail.text).toMatch(/Antes: Box 2 .*\nAhora: Box 3 /);
      expect(mail.text).toContain(`/mis-reservas?turno=${r.id}\n`);
      expect(await waiting()).toEqual([r.id]);
    });

    it('la confirma: se entera Yanina, una sola vez, y vuelven las reglas de siempre', async () => {
      await move(t.yanina, to(t.b3));
      const { boxChange } = await get();
      expect((await confirmIt(t.martin, boxChange.at)).status).toBe(403);
      expect((await confirmIt(t.yanina, boxChange.at)).status).toBe(403);
      const both = await Promise.all([confirmIt(t.laura, boxChange.at), confirmIt(t.laura, boxChange.at)]);
      expect(both.some((x) => x.status === 200)).toBe(true);
      expect((await confirmIt(t.laura, boxChange.at)).status).toBe(200);
      expect(mails('yanina').filter((m) => /confirmó el cambio de consultorio/.test(m.subject))).toHaveLength(
        1,
      );
      expect(await get()).toMatchObject({ needsAnswer: false, boxChange: { status: 'confirmado' } });
      expect(await waiting()).toEqual([]);
      expect((await move(t.laura, to(t.b2, { date: '2026-12-05' }))).status).toBe(400);
      t.ctx.setNow(new Date('2026-12-01T13:00:00Z'));
      expect((await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body.amount).toBe(20000);
    });

    it('no confirma un cambio que no vio', async () => {
      await move(t.yanina, to(t.b3));
      const seen = (await get()).boxChange.at;
      t.ctx.setNow(new Date(FIXED_NOW.getTime() + 60_000));
      await move(t.yanina, to(t.b1));
      const old = await confirmIt(t.laura, seen);
      expect(old.status).toBe(409);
      // Sigue contando como suyo el box que había elegido ella.
      expect(await get()).toMatchObject({ needsAnswer: true, boxChange: { from: { box: t.b2 } } });
    });

    it('la cancela: se devuelve todo, aunque falte un día y la seña no se devuelva', async () => {
      await t.yanina.patch('/api/settings').send({ depositNonRefundable: true });
      await move(t.yanina, to(t.b3));
      t.ctx.setNow(new Date('2026-12-02T13:00:00Z'));
      const preview = (await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body;
      expect(preview).toMatchObject({ amount: 40000, rule: expect.stringMatching(/cambió el consultorio/) });
      const res = await t.laura.post(`/api/bookings/${r.id}/cancel`);
      expect(res.body.refund.amount).toBe(40000);
      expect(res.body.reservation).toMatchObject({ status: 'cancelada', boxChange: { status: 'cancelado' } });
      expect(await waiting()).toEqual([]);
    });

    it('elige otro día sin gastar su cambio ni respetar los días, en su consultorio o en el nuevo', async () => {
      await t.yanina.patch('/api/settings').send({ rescheduleMax: 0, rescheduleDaysBefore: 10 });
      await move(t.yanina, to(t.b3));
      expect((await move(t.laura, to(t.b1, { date: '2026-12-04' }))).status).toBe(400);
      const broken = await move(t.laura, to(t.b2, { start: H(12), end: H(16) }));
      expect(broken.body.error.message).toMatch(/por el imprevisto/);
      const res = await move(t.laura, to(t.b2, { date: '2026-12-04' }));
      expect(res.status).toBe(200);
      expect(res.body.reservation).toMatchObject({
        box: { id: t.b2 },
        rescheduleCount: 0,
        needsAnswer: false,
        boxChange: { status: 'cambiado' },
      });
      expect(mails('yanina').at(-1).text).toMatch(/no le servía el cambio de consultorio/);
      // Ya respondió: otra vez corren las reglas del consultorio.
      expect((await move(t.laura, to(t.b2, { date: '2026-12-05' }))).status).toBe(400);
    });

    it('si vuelve a su consultorio, vuelve el precio: lo que faltaba devolverle en mano ya no se devuelve', async () => {
      await price(t.b3, 7500);
      await move(t.yanina, to(t.b3, { newTotal: 30000 }));
      expect(await Refund.countDocuments()).toBe(1);
      const res = await move(t.laura, to(t.b2, { date: '2026-12-04' }));
      expect(res.body.reservation).toMatchObject({
        total: 40000,
        paid: 40000,
        balance: 0,
        pricePerHour: 10000,
      });
      expect(await Refund.countDocuments()).toBe(0);
      expect(mails('laura').at(-1).text).toMatch(/ya no hace falta devolverte los \$10\.000/);
    });

    it('si la diferencia ya se había devuelto, queda como saldo', async () => {
      await price(t.b3, 7500);
      await move(t.yanina, to(t.b3, { newTotal: 30000 }));
      const [refund] = (await t.yanina.get('/api/refunds')).body.refunds;
      await t.yanina.post(`/api/refunds/${refund.id}/done`);
      const res = await move(t.laura, to(t.b2, { date: '2026-12-04' }));
      expect(res.body.reservation).toMatchObject({ total: 40000, paid: 30000, balance: 10000 });
      expect(mails('laura').at(-1).text).toMatch(/quedan \$10\.000 por pagar/);
    });

    it('si lo pidió ella, o Yanina lo deja donde estaba, no hay nada que confirmar', async () => {
      const asked = await move(t.yanina, to(t.b3, { requested: true }));
      expect(asked.body.reservation.needsAnswer).toBe(false);
      expect(mails('laura').at(-1).subject).toMatch(/^Cambió tu turno/);
      await move(t.yanina, to(t.b1));
      expect((await get()).needsAnswer).toBe(true);
      await move(t.yanina, to(t.b3));
      expect((await get()).needsAnswer).toBe(false);
      expect((await move(t.laura, to(t.b3, { date: '2026-12-04', requested: true }))).status).toBe(403);
      await price(t.b2, 20000);
      const more = await move(t.yanina, to(t.b2, { newTotal: 80000, requested: false }));
      expect(more.status).toBe(400);
    });

    it('el recordatorio del día anterior le insiste si no respondió', async () => {
      await move(t.yanina, to(t.b3));
      t.ctx.setNow(new Date('2026-12-02T13:00:00Z'));
      await t.ctx.services.jobsService.sendReminders();
      expect(mails('laura').at(-1).text).toMatch(/todavía no nos dijiste si te sirve/);
    });
  });

  it('para la devolución cuenta la fecha más temprana que tuvo por cambios de ella', async () => {
    // Faltan 8 días: devolución total. Lo pasa a 3 semanas después y cancela: sigue contando desde el 3/12.
    await t.laura
      .post(`/api/bookings/${r.id}/reschedule`)
      .send({ boxId: t.b2, date: '2026-12-17', start: H(8), end: H(12) });
    t.ctx.setNow(new Date('2026-11-30T13:00:00Z')); // a 3 días del 3/12 (a 17 del 17/12)
    const preview = (await t.laura.get(`/api/bookings/${r.id}/refund-preview`)).body;
    expect(preview.amount).toBe(20000); // pagó el total y cancela con menos de 7 días: 50 %
    expect(preview.rule).toMatch(/antes de cambiarlo/);
  });
});

describe('bloqueos semanales y de varios boxes', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('un bloqueo semanal aparece todas las semanas y se puede liberar un solo día', async () => {
    const res = await t.yanina.post('/api/agenda/blocks').send({
      boxIds: [t.b1, t.b3],
      date: '2026-12-02',
      start: H(16),
      end: H(20),
      weekly: true,
      note: 'Pacientes propios',
    });
    expect(res.status).toBe(201);
    expect(res.body.blocks).toHaveLength(2);
    const view = async (date) =>
      (await t.yanina.get(`/api/agenda?from=${date}&to=${date}`)).body.days[0].boxes;
    const dec9 = await view('2026-12-09');
    const block = dec9[t.b1].find((i) => i.kind === 'bloqueo');
    expect(block).toMatchObject({ start: H(16), recurring: true, note: 'Pacientes propios' });
    expect(dec9[t.b3].some((i) => i.kind === 'bloqueo')).toBe(true);
    expect((await view('2026-11-25'))[t.b1].some((i) => i.kind === 'bloqueo' && i.start === H(16))).toBe(
      false,
    );

    await t.yanina.delete(`/api/agenda/blocks/${block.blockId}?scope=day&date=2026-12-09`);
    expect((await view('2026-12-09'))[t.b1].some((i) => i.kind === 'bloqueo')).toBe(false);
    expect((await view('2026-12-16'))[t.b1].some((i) => i.kind === 'bloqueo')).toBe(true);
    // Para la profesional es "ocupado".
    const tenantView = (await t.laura.get('/api/agenda?from=2026-12-16&to=2026-12-16')).body.days[0].boxes[
      t.b1
    ];
    expect(tenantView.find((i) => i.start === H(16)).kind).toBe('ocupado');
  });

  it('no deja crear un bloqueo semanal que pisa una reserva de otra semana', async () => {
    const r = (await t.book(t.laura, { boxId: t.b1, dates: ['2026-12-09'], start: H(16), end: H(20) })).body
      .reservations[0];
    expect(r).toBeTruthy();
    const res = await t.yanina
      .post('/api/agenda/blocks')
      .send({ boxIds: [t.b1], date: '2026-12-02', start: H(16), end: H(20), weekly: true });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Mié 9\/12 .* Laura Gómez/);
  });
});

describe('devoluciones automáticas por Mercado Pago', () => {
  let t;
  let mp;
  beforeEach(async () => {
    mp = fakeMp();
    t = await prepare({ mp, env: { MP_ACCESS_TOKEN: 'TEST-1', MP_WEBHOOK_SECRET: SECRET } });
  });

  async function paidByMp() {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'] });
    const paymentId = mp.pay(res.body.checkout.id, 40000);
    expect((await webhook(t.ctx.app, paymentId)).status).toBe(200);
    return res.body.reservations[0].id;
  }

  it('al cancelar, lo pagado por Mercado Pago se devuelve solo', async () => {
    const id = await paidByMp();
    const res = await t.laura.post(`/api/bookings/${id}/cancel`);
    expect(res.status).toBe(200);
    expect(mp.refunds).toEqual([expect.objectContaining({ paymentId: '9001', amount: 40000 })]);
    expect(await Refund.findOne()).toMatchObject({ status: 'hecha', doneBy: 'sistema' });
    expect((await Reservation.findById(id)).cancel.refunded).toBe(true);
    expect(t.ctx.mailer.to('laura@demo.com').some((m) => m.subject === 'Te devolvimos $40.000')).toBe(true);
  });

  it('si Mercado Pago no puede, queda para reintentar, avisa y se puede hacer a mano', async () => {
    const id = await paidByMp();
    mp.failRefunds = true;
    await t.laura.post(`/api/bookings/${id}/cancel`);
    const refund = await Refund.findOne();
    expect(refund).toMatchObject({ status: 'fallida', lastError: 'Saldo insuficiente en la cuenta' });
    await t.ctx.services.jobsService.processRefunds(); // todavía no toca reintentar, pero avisa
    expect(t.ctx.mailer.to('yanina@demo.com').some((m) => /no se pudieron hacer/.test(m.subject))).toBe(true);
    const list = (await t.yanina.get('/api/refunds')).body.refunds;
    expect(list).toHaveLength(1);
    mp.failRefunds = false;
    expect((await t.yanina.post(`/api/refunds/${refund._id}/retry`)).body.refund.status).toBe('hecha');
    expect((await Reservation.findById(id)).cancel.refunded).toBe(true);
  });

  it('si una parte volvió sola, «Ya la devolví» cuenta solo lo que tiene que devolver ella', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'], payType: 'sena' });
    const { id, deposit, total } = res.body.reservations[0];
    await webhook(t.ctx.app, mp.pay(res.body.checkout.id, deposit));
    await t.yanina.post(`/api/bookings/${id}/balance`).send({ method: 'efectivo' });
    expect((await t.yanina.post(`/api/bookings/${id}/cancel`)).status).toBe(200);
    expect(mp.refunds.map((x) => x.amount)).toEqual([deposit]);
    expect((await t.yanina.post(`/api/bookings/${id}/refunded`)).body.reservation.cancel.refunded).toBe(true);
    const said = t.ctx.mailer.to('laura@demo.com').filter((m) => m.subject.startsWith('Te devolvimos'));
    const pesos = (n) => `$${n.toLocaleString('es-AR')}`;
    expect(said.map((m) => m.subject)).toEqual([
      `Te devolvimos ${pesos(deposit)}`,
      `Te devolvimos ${pesos(total - deposit)}`,
    ]);
    expect(said[1].text).toContain(
      `Ya te devolvimos ${pesos(total - deposit)} en efectivo por la reserva cancelada`,
    );
    expect(said[1].text).not.toMatch(/Puede tardar/);
  });

  it('si lo de Mercado Pago todavía está saliendo, lo que devolvió ella queda anotado y se le avisa', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'], payType: 'sena' });
    const { id, deposit } = res.body.reservations[0];
    await webhook(t.ctx.app, mp.pay(res.body.checkout.id, deposit));
    await t.yanina.post(`/api/bookings/${id}/balance`).send({ method: 'efectivo' });
    await t.yanina.post(`/api/bookings/${id}/cancel`);
    await Refund.updateOne({ method: 'mp' }, { status: 'procesando' });
    t.ctx.mailer.sent.length = 0;
    const first = await t.yanina.post(`/api/bookings/${id}/refunded`);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.reservation.cancel.refunded).toBe(false);
    expect(await Refund.findOne({ method: 'manual' })).toMatchObject({ status: 'hecha', doneBy: 'admin' });
    expect(t.ctx.mailer.to('laura@demo.com').map((m) => m.subject)).toEqual([
      expect.stringMatching(/^Te devolvimos /),
    ]);
    // De lo que falta ya no le toca nada a ella.
    const again = await t.yanina.post(`/api/bookings/${id}/refunded`);
    expect(again.body.error.message).toBe('Esa devolución la está haciendo el sistema por Mercado Pago.');
  });

  it('si Mercado Pago no pudo con su parte, «Ya la devolví» no la da por hecha: se sigue intentando', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'], payType: 'sena' });
    const { id, deposit, total } = res.body.reservations[0];
    await webhook(t.ctx.app, mp.pay(res.body.checkout.id, deposit));
    await t.yanina.post(`/api/bookings/${id}/balance`).send({ method: 'efectivo' });
    mp.failRefunds = true;
    await t.yanina.post(`/api/bookings/${id}/cancel`);
    // El detalle lo dice todo junto: lo de ella y lo que no salió.
    const detail = async (who = t.yanina) => (await who.get(`/api/bookings/${id}`)).body.reservation;
    expect(await detail()).toMatchObject({
      cancel: { refund: total, refunded: false },
      refundLeft: { own: total - deposit, failed: deposit, done: 0 },
    });
    expect(await detail(t.laura)).not.toHaveProperty('refundLeft');
    const marked = await t.yanina.post(`/api/bookings/${id}/refunded`);
    expect(marked.body.reservation.cancel.refunded).toBe(false);
    expect((await detail()).refundLeft).toEqual({ own: 0, failed: deposit, done: total - deposit });
    expect((await t.yanina.post(`/api/bookings/${id}/refunded`)).status).toBe(409); // de ella no queda nada
    expect(mp.refunds).toEqual([]);
    mp.failRefunds = false;
    t.ctx.setNow(new Date(FIXED_NOW.getTime() + 11 * 60 * 1000));
    await t.ctx.services.jobsService.processRefunds();
    expect(mp.refunds.map((x) => x.amount)).toEqual([deposit]);
    expect(await detail()).toMatchObject({ cancel: { refunded: true } });
    expect(await detail()).not.toHaveProperty('refundLeft');
  });

  it('una cancelada de antes, sin el detalle de la devolución, es toda de ella', async () => {
    const id = await paidByMp();
    await t.laura.post(`/api/bookings/${id}/cancel`);
    await Refund.deleteMany({});
    await Reservation.updateOne({ _id: id }, { 'cancel.refunded': false });
    const left = (await t.yanina.get(`/api/bookings/${id}`)).body.reservation.refundLeft;
    expect(left).toEqual({ own: 40000, failed: 0, done: 0 });
  });

  describe('la diferencia al pasar el turno a un consultorio más barato', () => {
    const cheaper = async (id) => {
      await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 7500 });
      return t.yanina
        .post(`/api/bookings/${id}/reschedule`)
        .send({ boxId: t.b3, date: '2026-12-10', start: H(8), end: H(12), newTotal: 30000 });
    };

    it('vuelve sola, y si después cancela se devuelve solo el resto', async () => {
      const id = await paidByMp();
      expect((await cheaper(id)).status).toBe(200);
      expect(mp.refunds).toEqual([expect.objectContaining({ paymentId: '9001', amount: 10000 })]);
      const mail = t.ctx.mailer.to('laura@demo.com').find((m) => m.subject === 'Te devolvimos $10.000');
      expect(mail.text).toMatch(/la diferencia por el cambio de consultorio/);
      await t.laura.post(`/api/bookings/${id}/cancel`);
      expect(mp.refunds.map((x) => x.amount)).toEqual([10000, 30000]);
      expect((await Reservation.findById(id)).cancel).toMatchObject({ refund: 30000, refunded: true });
    });

    it('si Mercado Pago no pudo, al cancelar no se devuelve de más', async () => {
      const id = await paidByMp();
      mp.failRefunds = true;
      await cheaper(id);
      expect(await Refund.findOne()).toMatchObject({ status: 'fallida', reason: 'cambio_box' });
      mp.failRefunds = false;
      await t.laura.post(`/api/bookings/${id}/cancel`);
      expect((await Reservation.findById(id)).cancel.refunded).toBe(true);
      t.ctx.setNow(new Date(FIXED_NOW.getTime() + 11 * 60 * 1000));
      await t.ctx.services.jobsService.processRefunds();
      expect(mp.refunds.map((x) => x.amount).sort()).toEqual([10000, 30000]);
      expect(await Refund.countDocuments({ status: { $ne: 'hecha' } })).toBe(0);
    });
  });

  it('un pago repetido se devuelve entero, una sola vez aunque Mercado Pago avise tres veces juntas', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'] });
    await webhook(t.ctx.app, mp.pay(res.body.checkout.id, 40000, '9001'));
    const again = mp.pay(res.body.checkout.id, 40000, '9002');
    await Promise.all([1, 2, 3].map(() => webhook(t.ctx.app, again)));
    expect(mp.refunds).toEqual([expect.objectContaining({ paymentId: '9002', amount: 40000 })]);
    expect(await Refund.countDocuments()).toBe(1);
  });

  it('si pagó la misma reserva con dos links, el segundo pago vuelve y se dice por qué', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'] });
    const id = res.body.reservations[0].id;
    const second = (await t.laura.post(`/api/bookings/${id}/checkout`)).body.checkout;
    await webhook(t.ctx.app, mp.pay(res.body.checkout.id, 40000, '9001'));
    await webhook(t.ctx.app, mp.pay(second.id, 40000, '9002'));
    expect(mp.refunds).toEqual([expect.objectContaining({ paymentId: '9002', amount: 40000 })]);
    const mail = t.ctx.mailer.to('laura@demo.com').find((m) => m.subject === 'Te devolvemos $40.000');
    expect(mail.text).toMatch(/\(ese turno ya estaba pagado\)/);
  });

  it('si llega menos plata de la que había que pagar, también vuelve', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'] });
    await webhook(t.ctx.app, mp.pay(res.body.checkout.id, 15000, '9001'));
    expect(mp.refunds).toEqual([expect.objectContaining({ paymentId: '9001', amount: 15000 })]);
    expect((await Reservation.findById(res.body.reservations[0].id)).status).toBe('pendiente_pago');
    const mail = t.ctx.mailer.to('yanina@demo.com').find((m) => /^Un pago que se devuelve/.test(m.subject));
    expect(mail.text).toMatch(/\$15\.000 .* no coincide con lo que tenía que pagar \(\$40\.000\)/);
  });

  it('si el servidor se reinicia mientras devuelve, la toma otra vuelta cuando vence el candado', async () => {
    const id = await paidByMp();
    mp.failRefunds = true;
    await t.laura.post(`/api/bookings/${id}/cancel`);
    mp.failRefunds = false;
    const at = (seconds) => new Date(FIXED_NOW.getTime() + seconds * 1000);
    await Refund.updateOne({}, { status: 'procesando', lockedUntil: at(90), nextAttemptAt: null });
    t.ctx.setNow(at(60));
    expect(await t.ctx.services.jobsService.processRefunds()).toBe(0); // puede estar en eso
    t.ctx.setNow(at(91));
    expect(await t.ctx.services.jobsService.processRefunds()).toBe(1);
    expect(mp.refunds.map((x) => x.amount)).toEqual([40000]);
    expect((await Reservation.findById(id)).cancel.refunded).toBe(true);
  });

  it('sin Mercado Pago conectado, a la administradora se le dice qué hacer', async () => {
    const id = await paidByMp();
    mp.refundPayment = async () => {
      throw Object.assign(new Error('El consultorio no puede cobrar.'), { code: 'MP_SIN_CUENTA' });
    };
    await t.laura.post(`/api/bookings/${id}/cancel`);
    const [refund] = (await t.yanina.get('/api/refunds')).body.refunds;
    expect(refund.lastError).toMatch(/^tu Mercado Pago no está conectado\. Conectalo en Ajustes/);
  });

  it('a la administradora se le dice si tiene que hacer algo con la devolución', async () => {
    const id = await paidByMp();
    await t.laura.post(`/api/bookings/${id}/cancel`);
    const mails = () => t.ctx.mailer.to('yanina@demo.com').filter((m) => /^Cancelación/.test(m.subject));
    expect(mails()[0].text).toMatch(
      /El sistema le devuelve \$40\.000 por Mercado Pago: no tenés que hacer nada\./,
    );
    // La que cobró en efectivo la tiene que devolver ella, y a la profesional no se le habla de la tarjeta.
    const cash = await t.yanina.post('/api/bookings/admin').send({
      tenantId: String(t.data.users.laura._id),
      boxId: t.b2,
      date: '2026-12-11',
      start: H(8),
      end: H(12),
      charge: 'total',
    });
    await t.laura.post(`/api/bookings/${cash.body.reservation.id}/cancel`);
    expect(mails().at(-1).text).toMatch(/Le tenés que devolver \$40\.000 en mano/);
    const [manual] = (await t.yanina.get('/api/refunds')).body.refunds;
    await t.yanina.post(`/api/refunds/${manual.id}/done`);
    expect(t.ctx.mailer.to('laura@demo.com').at(-1).text).toMatch(/Te devolvimos \$40\.000 en efectivo\.$/);
  });

  it('si la administración le saca un turno que no llegó a pagar, se le avisa', async () => {
    const res = await t.book(t.laura, { method: 'mp', dates: ['2026-12-10'] });
    await t.yanina.post(`/api/bookings/${res.body.reservations[0].id}/cancel`);
    const mail = t.ctx.mailer.to('laura@demo.com').at(-1);
    expect(mail.subject).toBe('Reserva cancelada · Jue 10/12, 8 a 12 h');
    expect(mail.text).toMatch(/La administración canceló tu reserva/);
    expect(mail.text).toMatch(/todavía no se había abonado nada/);
  });
});

describe('aviso de datos personales y reglamento', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('para reservar hay que haber aceptado la versión vigente del aviso', async () => {
    await t.yanina.patch('/api/settings').send({
      privacyText: 'Aviso nuevo de datos personales, versión dos, con todo lo que pide la ley 25.326.',
    });
    const blocked = await t.book(t.laura);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('PRIVACY_REQUIRED');
    const privacy = (await request(t.ctx.app).get('/api/public/privacy')).body;
    expect(privacy.version).toBe(2);
    expect((await t.laura.post('/api/auth/privacy').send({ version: 2, hash: privacy.hash })).status).toBe(
      200,
    );
    expect(await Consent.countDocuments({ user: t.data.users.laura._id })).toBe(2);
    expect((await t.book(t.laura)).status).toBe(201);
  });

  it('guarda el texto de cada versión del reglamento', async () => {
    await t.yanina.patch('/api/settings').send({ terms: 'Reglamento nuevo.' });
    expect((await t.laura.get('/api/settings/terms/1')).body.text).toMatch(/limpio y ordenado/);
    expect((await t.laura.get('/api/settings/terms/2')).body.text).toBe('Reglamento nuevo.');
  });
});

describe('saldos por cobrar', () => {
  it('cada profesional muestra lo que debe y el resumen el total', async () => {
    const t = await prepare();
    const users = (await t.yanina.get('/api/users')).body.users;
    const stats = (await t.yanina.get('/api/stats')).body;
    const total = users.reduce((a, u) => a + u.debt, 0);
    expect(total).toBeGreaterThan(0);
    expect(stats.debtTotal).toBe(total);
  });
});

describe('facturación con ARCA (simulado)', () => {
  it('factura el rango y luego solo los turnos restantes del mes', async () => {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const t = await prepare({
      env: { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      arca: { fetchFn: arcaSim.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') },
    });
    await Settings.updateOne(
      {},
      {
        $set: {
          'billing.businessName': 'Consultorio Prueba',
          'billing.address': 'Calle 123',
        },
      },
    );
    for (const date of ['2026-10-05', '2026-10-12'])
      await Reservation.create({
        tenant: t.data.users.laura._id,
        box: t.b1,
        date,
        start: H(8),
        end: H(12),
        payType: 'total',
        method: 'mp',
        total: 40000,
        paid: 40000,
        status: 'confirmada',
        payments: [],
      });
    // El cartel de «Facturar» mostró otra cosa (por ejemplo, antes de que se sumara un turno): no se factura nada.
    const shown = (await t.yanina.get('/api/invoices?from=2026-10-01&to=2026-10-07')).body.rows[0];
    expect(shown).toMatchObject({ amount: 40000, reservations: [expect.any(String)] });
    for (const expected of [
      { amount: 39000, reservations: shown.reservations },
      { amount: 40000, reservations: [] },
      { amount: 40000, reservations: [String(t.data.users.laura._id)] },
    ]) {
      const stale = (
        await t.yanina
          .post('/api/invoices/run')
          .send({ from: '2026-10-01', to: '2026-10-07', tenant: String(t.data.users.laura._id), expected })
      ).body;
      expect(stale.error.codigo).toBe('cambio_desde_el_cartel');
      expect(stale.emitidas).toHaveLength(0);
    }
    expect(arcaSim.comprobantes.size).toBe(0);
    expect(await Invoice.countDocuments()).toBe(0);
    // Sin decir a quién, o con datos raros, no se acepta.
    for (const body of [
      { from: '2026-10-01', to: '2026-10-07', expected: { amount: 40000, reservations: shown.reservations } },
      {
        from: '2026-10-01',
        to: '2026-10-07',
        tenant: String(t.data.users.laura._id),
        expected: { amount: -1, reservations: ['mal'] },
      },
    ])
      expect((await t.yanina.post('/api/invoices/run').send(body)).status).toBe(400);
    const first = (await t.yanina.post('/api/invoices/run').send({ from: '2026-10-01', to: '2026-10-07' }))
      .body;
    expect(first.emitidas).toHaveLength(1);
    expect([...arcaSim.comprobantes.values()][0].datos).toMatchObject({
      FchServDesde: '20261001',
      FchServHasta: '20261007',
    });
    const inv = await Invoice.findById(first.emitidas[0].id);
    expect(inv).toMatchObject({
      period: '2026-10-01..2026-10-07',
      from: '2026-10-01',
      to: '2026-10-07',
      amount: 40000,
      comprobante: { servicioDesde: '2026-10-01', servicioHasta: '2026-10-07' },
    });
    expect((await t.yanina.get(`/api/invoices/${inv.id}/pdf`)).headers['content-disposition']).toContain(
      'del 01-10-2026 al 07-10-2026',
    );
    const pending = await Invoice.create({
      ...inv.toObject(),
      _id: undefined,
      period: '2026-10-05..2026-10-05',
      from: '2026-10-05',
      to: '2026-10-05',
      status: 'pendiente',
    });
    const blocked = (await t.yanina.post('/api/invoices/run').send({ from: '2026-10-05', to: '2026-10-05' }))
      .body;
    expect(blocked.sinIntentar).toEqual([
      expect.objectContaining({
        motivo: 'Algunos turnos ya se facturaron en otra factura: volvé a cargar la página.',
      }),
    ]);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(1);
    await Invoice.updateOne({ _id: pending._id }, { status: 'incierta', numberAt: FIXED_NOW });
    const uncertain = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(uncertain.inciertas).toHaveLength(1);
    expect(uncertain.sinIntentar).toHaveLength(1);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(1);
    await Invoice.updateOne({ _id: pending._id }, { status: 'rechazada' });
    const overview = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(overview.rows[0].amount).toBe(40000);
    expect(overview.rows[0].billed).toHaveLength(1);
    const second = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(second.emitidas).toHaveLength(1);
    expect((await Invoice.findById(second.emitidas[0].id)).amount).toBe(40000);
    await Reservation.create({
      tenant: t.data.users.laura._id,
      box: t.b1,
      date: '2026-10-06',
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      total: 40000,
      paid: 40000,
      status: 'confirmada',
      payments: [],
    });
    const late = (await t.yanina.get('/api/invoices?from=2026-10-01&to=2026-10-07')).body;
    expect(late.rows[0]).toMatchObject({
      amount: 40000,
      invoice: { status: 'emitida', from: '2026-10-01', to: '2026-10-07' },
    });
    // Para mostrar: todos los turnos de esas fechas, con el ya facturado marcado; para facturar, solo el nuevo.
    expect(late.rows[0].allAmount).toBe(80000);
    expect(late.rows[0].allItems.map((i) => [i.date, i.invoiced])).toEqual([
      ['2026-10-05', 'emitida'],
      ['2026-10-06', null],
    ]);
    expect(late.rows[0].items.map((i) => i.date)).toEqual(['2026-10-06']);
    expect(
      (await t.yanina.post('/api/invoices/run').send({ from: '2026-10-01', to: '2026-10-07' })).body.emitidas,
    ).toHaveLength(0);
    await Invoice.updateOne({ _id: second.emitidas[0].id }, { $unset: { from: 1, to: 1 } });
    const overlap = (await t.yanina.get('/api/invoices?from=2026-10-12&to=2026-10-12')).body;
    expect(overlap.rows[0].amount).toBe(0);
    expect(overlap.rows[0]).toMatchObject({ allAmount: 40000, allHours: 4 });
    expect(overlap.rows[0].allItems).toEqual([expect.objectContaining({ invoiced: 'emitida' })]);
    expect(overlap.rows[0].billed[0]).toMatchObject({ from: '2026-10-01', to: '2026-10-31', count: 1 });
    expect(
      (await t.yanina.post('/api/invoices/run').send({ from: '2026-10-12', to: '2026-10-12' })).body.emitidas,
    ).toHaveLength(0);
    await Reservation.updateOne(
      { date: '2026-10-12', tenant: t.data.users.laura._id },
      { status: 'cancelada' },
    );
    const changed = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(changed.rows[0].changed).toBe(true);
    for (const query of [
      'from=2026-10-08&to=2026-10-07',
      'from=2026-10-01&to=2026-11-26',
      'from=2025-01-01&to=2026-01-02',
    ])
      expect((await t.yanina.get(`/api/invoices?${query}`)).status).toBe(400);
  });

  it('emite una Factura C por profesional del mes, no repite y deja aparte a quien le falta la CUIT', async () => {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const t = await prepare({
      env: { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      arca: { fetchFn: arcaSim.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') },
    });
    await Settings.updateOne(
      {},
      {
        $set: {
          'billing.businessName': 'Consultorio Prueba',
          'billing.address': 'Calle 123',
        },
      },
    );
    const mk = (tenant, date) =>
      Reservation.create({
        tenant,
        box: t.b1,
        date,
        start: H(8),
        end: H(12),
        payType: 'total',
        method: 'mp',
        total: 40000,
        paid: 40000,
        status: 'confirmada',
        payments: [],
      });
    await mk(t.data.users.laura._id, '2026-10-05');
    await mk(t.data.users.laura._id, '2026-10-12');
    await mk(t.data.users.martin._id, '2026-10-06');
    await User.updateOne(
      { _id: t.data.users.martin._id },
      { cuit: '20123456786', ivaCondition: 'monotributo' },
    );

    const vista = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(vista.rows.find((r) => r.tenant.name === 'Laura Gómez').items).toEqual([
      expect.objectContaining({ date: '2026-10-05', start: 480, end: 720, hours: 4, amount: 40000 }),
      expect.objectContaining({ date: '2026-10-12', hours: 4 }),
    ]);
    expect(
      (
        await t.yanina
          .post('/api/invoices/run')
          .send({ period: '2026-09', tenant: String(t.data.users.laura._id) })
      ).status,
    ).toBe(404);
    expect((await t.yanina.post('/api/invoices/run').send({ period: '2026-10', tenant: 'mal' })).status).toBe(
      400,
    );
    expect((await t.yanina.post('/api/invoices/run').send({ period: '2026-11' })).status).toBe(400); // mes en curso
    // Con lo mismo que mostró el cartel de «Facturar» (los turnos en otro orden no importan), se factura.
    const laura = vista.rows.find((r) => r.tenant.name === 'Laura Gómez');
    const run = (
      await t.yanina.post('/api/invoices/run').send({
        period: '2026-10',
        tenant: String(t.data.users.laura._id),
        expected: { amount: laura.amount, reservations: [...laura.reservations].reverse() },
      })
    ).body;
    expect(run.error).toBeUndefined();
    expect(run.emitidas).toHaveLength(1);
    expect(run.faltan).toHaveLength(0);
    expect(await Invoice.countDocuments()).toBe(1);
    await User.updateOne({ _id: t.data.users.martin._id }, { cuit: '' });
    const inv = await Invoice.findOne();
    expect(inv).toMatchObject({ status: 'emitida', amount: 80000, number: 1, pointOfSale: 3 });
    expect(inv.items).toHaveLength(2);
    expect(inv.items[0]).toMatchObject({ date: '2026-10-05', hours: 4, amount: 40000 });
    expect(inv.cae).toMatch(/^\d+$/);
    const singlePdf = await t.yanina.get(`/api/invoices/${inv.id}/pdf`);
    expect(singlePdf.status).toBe(200);
    expect(singlePdf.headers['content-type']).toMatch(/application\/pdf/);
    expect(singlePdf.headers['content-disposition']).toContain('filename*=UTF-8');
    expect(singlePdf.headers['content-disposition']).toContain(
      'filename="Factura - Laura Gomez - octubre de 2026.pdf"',
    );
    const monthPdf = await t.yanina.get('/api/invoices/pdf?period=2026-10');
    expect(monthPdf.status).toBe(200);
    expect(monthPdf.headers['content-type']).toMatch(/application\/pdf/);
    expect((await t.laura.get(`/api/invoices/${inv.id}/pdf`)).status).toBe(403);
    expect((await t.laura.get('/api/invoices/pdf?period=2026-10')).status).toBe(403);
    expect((await t.yanina.get('/api/invoices/pdf?period=2026-09')).status).toBe(404);
    await Invoice.updateOne({ _id: inv.id }, { status: 'rechazada' });
    expect((await t.yanina.get(`/api/invoices/${inv.id}/pdf`)).status).toBe(404);
    await Invoice.updateOne({ _id: inv.id }, { status: 'emitida' });

    const again = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(again.emitidas).toHaveLength(0);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(1);
    const view = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(view.rows.find((r) => r.tenant.name === 'Laura Gómez').invoice.status).toBe('emitida');
  });

  it('saltea a la profesional sin domicilio fiscal', async () => {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const t = await prepare({
      env: { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      arca: { fetchFn: arcaSim.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') },
    });
    await Settings.updateOne(
      {},
      {
        $set: {
          'billing.businessName': 'Consultorio',
          'billing.address': 'Calle 123',
        },
      },
    );
    await User.updateOne({ _id: t.data.users.laura._id }, { address: '' });
    await Reservation.create({
      tenant: t.data.users.laura._id,
      box: t.b1,
      date: '2026-10-05',
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      total: 40000,
      paid: 40000,
      status: 'confirmada',
      payments: [],
    });
    const vista = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(vista.rows.find((r) => r.tenant.id === String(t.data.users.laura._id)).missing).toBe(
      'domicilio fiscal',
    );
    const run = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(run.faltan).toEqual([expect.objectContaining({ missing: 'domicilio fiscal' })]);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(0);

    // A consumidor final no se le pide el domicilio (RG 1415, Anexo II): se factura igual.
    await User.updateOne({ _id: t.data.users.laura._id }, { ivaCondition: 'consumidor_final' });
    const cf = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(cf.rows.find((r) => r.tenant.id === String(t.data.users.laura._id)).missing).toBeNull();
    const again = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(again.faltan ?? []).toEqual([]);
    expect(again.emitidas).toHaveLength(1);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(1);
  });

  it('Ingresos Brutos e inicio de actividades ya no se guardan (una pestaña vieja guarda igual)', async () => {
    const t = await prepare();
    const res = await t.yanina.patch('/api/settings').send({
      billing: { businessName: 'Consultorio', grossIncome: 'Exento', activityStart: '2020-01-01' },
    });
    expect(res.status).toBe(200);
    const billing = (await t.yanina.get('/api/settings')).body.settings.billing;
    expect(billing.businessName).toBe('Consultorio');
    expect(billing).not.toHaveProperty('grossIncome');
    expect(billing).not.toHaveProperty('activityStart');
  });

  it('bloquea al consultorio sin razón social', async () => {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const t = await prepare({
      env: { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      arca: { fetchFn: arcaSim.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') },
    });
    await Settings.updateOne(
      {},
      {
        $set: {
          'billing.businessName': '',
          'billing.address': 'Calle 123',
        },
      },
    );
    const vista = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(vista.emitterMissing).toBe('razón social');
    const run = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(run.error.codigo).toBe('faltan_datos_facturacion');
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(0);
  });

  it('factura sin Ingresos Brutos ni inicio de actividades (ARCA no los pide)', async () => {
    const arcaSim = crearArcaSimulado({ puntosDeVenta: [3] });
    const t = await prepare({
      env: { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: '20123456786', ARCA_TEST_POINT_OF_SALE: '3' },
      arca: { fetchFn: arcaSim.fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') },
    });
    await Settings.updateOne(
      {},
      {
        $set: {
          'billing.businessName': 'Consultorio',
          'billing.address': 'Calle 123',
        },
      },
    );
    await Reservation.create({
      tenant: t.data.users.laura._id,
      box: t.b1,
      date: '2026-10-05',
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      total: 40000,
      paid: 40000,
      status: 'confirmada',
      payments: [],
    });
    const vista = (await t.yanina.get('/api/invoices?period=2026-10')).body;
    expect(vista.emitterMissing).toBeNull();
    const run = (await t.yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(run.error).toBeUndefined();
    expect(run.emitidas).toHaveLength(1);
    expect(arcaSim.cuantos('FECAESolicitar')).toBe(1);
  });

  it('apagada no factura', async () => {
    const t = await prepare();
    const res = await t.yanina.post('/api/invoices/run').send({ period: '2026-10' });
    expect(res.status).toBe(409);
  });
});

describe('copia de seguridad', () => {
  it('se cifra con la llave pública y solo se abre con la privada (sin pases de Mercado Pago)', async () => {
    await prepare();
    await MpAccount.create({ key: 'main', status: 'conectada', accessToken: 'secreto' });
    await Settings.db.collection('categories').insertOne({ name: 'Coaches', pricePerHour: 25000 }); // ya no se usa
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sealed = sealBackup(await dumpDatabase(), [publicKey]);
    expect(sealed.toString()).not.toMatch(/Laura/);
    const text = openBackup(sealed, privateKey);
    expect(text).toMatch(/Laura Gómez/);
    expect(text).toMatch(/Coaches/);
    expect(text).not.toMatch(/secreto/);
    expect(() => openBackup(sealed, other.privateKey)).toThrow(/no se cifró para esa llave/);
  });

  it('el trabajo diario la guarda en el almacenamiento', async () => {
    const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = publicKey.export({ type: 'spki', format: 'pem' });
    const t = await prepare({ env: { BACKUP_PUBLIC_KEYS: Buffer.from(pem).toString('base64') } });
    const result = await t.ctx.services.jobsService.dailyBackup();
    expect(result.key).toBe('backups/2026-11-25.ecopia');
    expect(result.bytes).toBeGreaterThan(500);
  });
});
