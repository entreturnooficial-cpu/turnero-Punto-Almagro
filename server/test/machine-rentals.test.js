import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Checkout, Machine, Refund, Reservation, Settings } from '../src/DAO/mongo/models/index.js';
import { quote } from '../src/utils/agenda.util.js';
import { renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';

const H = (h) => h * 60;
// "Hoy" es el miércoles 25/11/2026 a las 10:00.
const LATER = '2026-12-10'; // jueves, con más de 7 días de anticipación
const SOON = '2026-11-28'; // sábado, dentro de los 7 días
const MIN = 60_000;

/** Mercado Pago falso: anota los links que se piden y las devoluciones que se hacen. */
function fakeMp() {
  return {
    preferences: [],
    refunds: [],
    down: false,
    async createPreference(body) {
      if (this.down) throw new Error('Mercado Pago no responde');
      this.preferences.push(body);
      return { id: `pref-${this.preferences.length}`, init_point: 'https://mp.test/checkout' };
    },
    async getPayment() {
      return null;
    },
    async searchPayments() {
      return [];
    },
    async refundPayment(paymentId, amount) {
      this.refunds.push({ paymentId: String(paymentId), amount });
      return { id: `ref-${this.refunds.length}`, status: 'approved' };
    },
  };
}

async function prepare() {
  const mp = fakeMp();
  const ctx = makeApp({}, { mp });
  const data = await seed();
  const [b1, b2, b3] = data.boxes.map((b) => String(b._id));
  const [laura, martin, yanina] = [
    await loginAs(ctx.app, 'laura'),
    await loginAs(ctx.app, 'martin'),
    await loginAs(ctx.app, 'yanina'),
  ];
  const laser = String((await Machine.findOne({ name: 'Depiladora láser' }))._id); // $ 5.000 la hora

  let payments = 5000;
  /** Mercado Pago avisa que se aprobó el pago de ese cobro. */
  const pay = async (checkout, id = String(++payments)) => {
    await ctx.services.paymentsService.applyPayment({
      id,
      status: 'approved',
      transaction_amount: checkout.amount,
      currency_id: 'ARS',
      external_reference: checkout.id,
    });
    return id;
  };
  /** Un turno ya pagado de 8 a 12 (salvo que se diga otra cosa). */
  const turn = async (who, over = {}) => {
    const res = await who.post('/api/bookings').send({
      boxId: b2,
      dates: [LATER],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
      ...over,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await pay(res.body.checkout);
    return res.body.reservations[0].id;
  };
  const rent = (who, id, start, end, machineId = laser) =>
    who.post(`/api/bookings/${id}/machines`).send({ machineId, start: H(start), end: H(end) });
  const hours = async (who, id) => (await who.get(`/api/bookings/${id}/machines/${laser}/hours`)).body;
  const find = (id) => Reservation.findById(id).lean();
  return { ctx, mp, data, b1, b2, b3, laura, martin, yanina, laser, pay, turn, rent, hours, find };
}

describe('el precio cuenta las horas de cada máquina', () => {
  const settings = { pricePerHour: 10000, depositPct: 50 };
  it('sin horas propias va por todo el turno; con horas, solo por esas', () => {
    const price = (machines) => quote(settings, H(8), H(12), { machines }).total;
    expect(price([])).toBe(40000);
    expect(price([{ pricePerHour: 5000 }])).toBe(60000);
    expect(price([{ pricePerHour: 5000, start: H(10), end: H(12) }])).toBe(50000);
    expect(price([{ pricePerHour: 5000, start: H(8), end: H(8) + 30 }])).toBe(42500);
  });
});

describe('alquilar una máquina por horas', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('se paga sola por esas horas y queda sumada al turno', async () => {
    const id = await t.turn(t.laura);
    expect(await t.hours(t.laura, id)).toMatchObject({
      machine: { name: 'Depiladora láser', pricePerHour: 5000 },
      start: H(8),
      end: H(12),
      busy: [],
      mine: [],
      minMinutes: 60,
      removable: true,
    });

    const res = await t.rent(t.laura, id, 10, 12);
    expect(res.status).toBe(201);
    expect(res.body.checkout).toMatchObject({ amount: 10000, provider: 'mercadopago' });
    // El link dice qué se paga y vence cuando se suelta la máquina.
    const pref = t.mp.preferences.at(-1);
    expect(pref.items[0]).toMatchObject({
      title: 'Depiladora láser · Jue 10/12 · 10:00 a 12:00',
      unit_price: 10000,
    });
    expect(pref.expiration_date_to).toBe(new Date(FIXED_NOW.getTime() + 15 * MIN).toISOString());
    // Hasta que no paga, el turno no cambia.
    expect(await t.find(id)).toMatchObject({ total: 40000, paid: 40000, machines: [] });

    t.ctx.mailer.sent.length = 0;
    await t.pay(res.body.checkout);
    const r = await t.find(id);
    expect(r).toMatchObject({ total: 50000, paid: 50000, status: 'confirmada' });
    expect(r.machines).toHaveLength(1);
    expect(r.machines[0]).toMatchObject({
      name: 'Depiladora láser',
      pricePerHour: 5000,
      start: H(10),
      end: H(12),
      amount: 10000,
    });
    expect(r.payments.at(-1)).toMatchObject({ kind: 'maquina', amount: 10000, method: 'mp' });
    expect((await t.hours(t.laura, id)).mine).toEqual([{ start: H(10), end: H(12) }]);

    const [toLaura] = t.ctx.mailer.to('laura@demo.com');
    expect(toLaura.subject).toBe('Máquina alquilada · Jue 10/12');
    expect(toLaura.text).toContain('Depiladora láser de 10:00 a 12:00');
    expect(toLaura.text).toContain('Pagaste $10.000 por Mercado Pago.');
    const [toYanina] = t.ctx.mailer.to('yanina@demo.com');
    expect(toYanina.subject).toBe('Máquina alquilada: Laura Gómez');
    expect(toYanina.text).toContain('Box 2 · Jueves 10 de diciembre · 08:00 a 12:00');
  });

  it('dos profesionales la pueden usar la misma mañana, en horas distintas', async () => {
    const mine = await t.turn(t.laura);
    const his = await t.turn(t.martin, { boxId: t.b3 });
    const first = await t.rent(t.laura, mine, 8, 10);
    // Mientras Laura paga ya está tomada, y a Martín no se le dice quién la tiene.
    expect((await t.hours(t.martin, his)).busy).toEqual([{ start: H(8), end: H(10) }]);
    const clash = await t.rent(t.martin, his, 9, 11);
    expect(clash.status).toBe(409);
    expect(clash.body.error.message).toBe(
      'Depiladora láser ya está reservada el Jueves 10 de diciembre en ese horario.',
    );
    const other = await t.rent(t.martin, his, 10, 12);
    expect(other.status).toBe(201);
    await t.pay(first.body.checkout);
    await t.pay(other.body.checkout);
    expect((await t.find(mine)).total).toBe(50000);
    expect((await t.find(his)).total).toBe(50000);
  });

  it('si el consultorio dice que no se puede mover, queda tomada todo el turno', async () => {
    const mine = await t.turn(t.laura);
    const his = await t.turn(t.martin, { boxId: t.b3 });
    const evening = await t.turn(t.martin, { boxId: t.b3, start: H(16), end: H(20) });
    expect((await t.yanina.patch('/api/settings').send({ machinesMove: false })).status).toBe(200);
    await t.pay((await t.rent(t.laura, mine, 8, 10)).body.checkout);

    expect((await t.hours(t.martin, his)).busy).toEqual([{ start: H(8), end: H(12) }]);
    expect((await t.rent(t.martin, his, 10, 12)).status).toBe(409);
    // Laura, en su mismo turno, puede sumar más horas; y a la tarde queda libre.
    expect((await t.rent(t.laura, mine, 10, 11)).status).toBe(201);
    expect((await t.rent(t.martin, evening, 16, 17)).status).toBe(201);
  });

  it('si las dos la piden a la vez, la consigue una sola', async () => {
    const mine = await t.turn(t.laura);
    const his = await t.turn(t.martin, { boxId: t.b3 });
    const res = await Promise.all([t.rent(t.laura, mine, 10, 12), t.rent(t.martin, his, 10, 12)]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('para reservar un turno entero con la máquina, tiene que estar libre todas esas horas', async () => {
    const mine = await t.turn(t.laura);
    await t.pay((await t.rent(t.laura, mine, 10, 12)).body.checkout);
    const free = async (start, end) => {
      const res = await t.martin.get(
        `/api/catalog/machines/availability?date=${LATER}&start=${H(start)}&end=${H(end)}`,
      );
      return res.body.machines.find((m) => m.id === t.laser).available;
    };
    expect(await free(8, 12)).toBe(false);
    expect(await free(12, 16)).toBe(true);
    const res = await t.martin.post('/api/bookings').send({
      boxId: t.b3,
      dates: [LATER],
      start: H(8),
      end: H(12),
      payType: 'total',
      acceptTerms: true,
      termsVersion: 1,
      machineIds: [t.laser],
    });
    expect(res.status).toBe(409);
  });

  it('solo en un turno propio, confirmado y con horas que entren', async () => {
    const id = await t.turn(t.laura);
    const message = async (p) => (await p).body.error.message;
    expect((await t.rent(t.martin, id, 10, 12)).status).toBe(403);
    expect((await t.rent(t.yanina, id, 10, 12)).status).toBe(403);
    expect(await message(t.rent(t.laura, id, 7, 9))).toBe('Elegí horas que estén dentro de tu turno.');
    expect(await message(t.rent(t.laura, id, 11, 13))).toBe('Elegí horas que estén dentro de tu turno.');
    expect((await t.rent(t.laura, id, 11, 10)).status).toBe(400);

    await t.yanina.patch('/api/settings').send({ machineMinHours: 2 });
    expect((await t.hours(t.laura, id)).minMinutes).toBe(120);
    expect(await message(t.rent(t.laura, id, 10, 11))).toBe(
      'Las máquinas se alquilan por 2 horas como mínimo.',
    );
    expect((await t.rent(t.laura, id, 10, 12)).status).toBe(201);

    await t.yanina.patch(`/api/catalog/machines/${t.laser}`).send({ active: false });
    expect(await message(t.rent(t.laura, id, 10, 12))).toBe('Esa máquina ya no está para alquilar.');
    await t.yanina.patch(`/api/catalog/machines/${t.laser}`).send({ active: true });

    await Reservation.updateOne({ _id: id }, { status: 'pendiente_pago', holdUntil: FIXED_NOW });
    expect(await message(t.rent(t.laura, id, 10, 12))).toBe(
      'Para alquilar una máquina, el turno tiene que estar confirmado.',
    );
  });

  it('durante el turno se puede alquilar para más tarde, no para una hora que ya pasó', async () => {
    const id = await t.turn(t.laura, { dates: [SOON] });
    t.ctx.setNow(new Date(`${SOON}T12:20:00Z`)); // las 9:20
    expect(await t.hours(t.laura, id)).toMatchObject({ passed: H(9) + 20, removable: false });
    expect((await t.rent(t.laura, id, 9, 10)).body.error.message).toBe('Esa hora ya pasó. Elegí otra.');
    expect((await t.rent(t.laura, id, 10, 11)).status).toBe(201);
    t.ctx.setNow(new Date(`${SOON}T15:30:00Z`)); // las 12:30, ya terminó
    expect((await t.rent(t.laura, id, 11, 12)).body.error.message).toBe('Ese turno ya pasó.');
  });

  it('en un turno señado no toca la seña ni el saldo, y no cuenta para el tope de la seña', async () => {
    const res = await t.laura.post('/api/bookings').send({
      boxId: t.b2,
      dates: [LATER],
      start: H(8),
      end: H(12),
      payType: 'sena',
      acceptTerms: true,
      termsVersion: 1,
    });
    await t.pay(res.body.checkout);
    const id = res.body.reservations[0].id;
    await t.pay((await t.rent(t.laura, id, 8, 12)).body.checkout); // $ 20.000
    const r = (await t.laura.get(`/api/bookings/${id}`)).body.reservation;
    expect(r).toMatchObject({ total: 60000, paid: 40000, deposit: 20000, balance: 20000 });

    // Debe ese turno de $ 40.000 (y los de los datos de ejemplo): el tope justo para sumar otro de $ 40.000.
    const owing = await Reservation.find({
      tenant: t.data.users.laura._id,
      status: 'confirmada',
      $expr: { $lt: ['$paid', '$total'] },
    });
    const owed = owing.reduce((sum, x) => sum + x.total, 0) - 20000;
    await t.yanina.patch('/api/settings').send({ depositCap: owed + 40000 });
    const next = { boxId: t.b2, dates: ['2026-12-11'], start: H(8), end: H(12), payType: 'sena' };
    const more = await t.laura.post('/api/bookings').send({ ...next, acceptTerms: true, termsVersion: 1 });
    expect(more.status, JSON.stringify(more.body)).toBe(201);
  });

  it('si Mercado Pago no responde, lo dice y no la deja tomada', async () => {
    const id = await t.turn(t.laura);
    const his = await t.turn(t.martin, { boxId: t.b3 });
    t.mp.down = true;
    const res = await t.rent(t.laura, id, 10, 12);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('No pudimos abrir Mercado Pago. Probá de nuevo en un rato.');
    t.mp.down = false;
    expect((await t.rent(t.martin, his, 10, 12)).status).toBe(201);
  });
});

describe('pagos que llegan tarde o de más', () => {
  let t;
  let mine;
  let his;
  beforeEach(async () => {
    t = await prepare();
    mine = await t.turn(t.laura);
    his = await t.turn(t.martin, { boxId: t.b3 });
  });
  const later = (min) => new Date(FIXED_NOW.getTime() + min * MIN);

  it('si vence el plazo se libera; el pago tardío vale solo si sigue libre', async () => {
    const first = await t.rent(t.laura, mine, 10, 12);
    t.ctx.setNow(later(16));
    expect((await t.hours(t.martin, his)).busy).toEqual([]);
    await t.pay(first.body.checkout); // tarde, pero nadie la tomó
    expect((await t.find(mine)).total).toBe(50000);
  });

  it('si en el medio la tomó otra, se devuelve entero y el turno queda como estaba', async () => {
    const first = await t.rent(t.laura, mine, 10, 12);
    t.ctx.setNow(later(16));
    await t.pay((await t.rent(t.martin, his, 11, 12)).body.checkout);
    t.ctx.mailer.sent.length = 0;
    const paymentId = await t.pay(first.body.checkout);

    expect(await t.find(mine)).toMatchObject({ total: 40000, paid: 40000, machines: [] });
    expect((await Checkout.findById(first.body.checkout.id)).status).toBe('sin_maquina');
    expect(t.mp.refunds).toEqual([{ paymentId, amount: 10000 }]);
    expect(t.ctx.mailer.to('laura@demo.com')[0].subject).toBe('Te devolvemos $10.000');
    expect(t.ctx.mailer.to('yanina@demo.com')[0].subject).toBe('Devolver pago de una máquina: Laura Gómez');
  });

  it('si cambia de idea antes de pagar, suelta la anterior; si paga las dos, vale la primera que entra', async () => {
    const first = await t.rent(t.laura, mine, 8, 10);
    const second = await t.rent(t.laura, mine, 9, 11);
    expect(second.status).toBe(201);
    expect((await t.hours(t.martin, his)).busy).toEqual([{ start: H(9), end: H(11) }]);
    await t.pay(second.body.checkout);
    const extra = await t.pay(first.body.checkout); // el link viejo: se pisa con la que ya pagó
    expect((await t.find(mine)).machines).toHaveLength(1);
    expect(t.mp.refunds).toEqual([{ paymentId: extra, amount: 10000 }]);
  });

  it('si canceló el turno o lo cambió de día mientras pagaba, se devuelve', async () => {
    const res = await t.rent(t.laura, mine, 10, 12);
    await t.laura.post(`/api/bookings/${mine}/cancel`);
    t.mp.refunds.length = 0;
    const paymentId = await t.pay(res.body.checkout);
    expect(t.mp.refunds).toEqual([{ paymentId, amount: 10000 }]);
  });
});

describe('la máquina sigue al turno', () => {
  let t;
  let id;
  beforeEach(async () => {
    t = await prepare();
    id = await t.turn(t.laura);
    await t.pay((await t.rent(t.laura, id, 10, 12)).body.checkout);
  });
  const move = (t, who, id, over) =>
    who.post(`/api/bookings/${id}/reschedule`).send({
      boxId: t.b2,
      date: '2026-12-11',
      start: H(8),
      end: H(12),
      ...over,
    });

  it('al cambiar de horario se corre con él', async () => {
    const res = await move(t, t.laura, id, { start: H(16), end: H(20) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = await t.find(id);
    expect(r).toMatchObject({ date: '2026-12-11', start: H(16), total: 50000 });
    expect(r.machines[0]).toMatchObject({ start: H(18), end: H(20), amount: 10000 });
  });

  it('no se puede cambiar a un horario en el que otra ya la tiene', async () => {
    const his = await t.turn(t.martin, { boxId: t.b3, dates: ['2026-12-11'] });
    await t.pay((await t.rent(t.martin, his, 11, 12)).body.checkout);
    expect((await move(t, t.laura, id)).status).toBe(409);
    expect((await move(t, t.laura, id, { start: H(12), end: H(16) })).status).toBe(200);
  });

  it('al pasarlo a un box más barato cuenta solo sus horas', async () => {
    await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 8000 });
    const prices = (await t.yanina.get(`/api/bookings/${id}/box-prices`)).body.prices;
    expect(prices[t.b3]).toBe(42000); // 4 h × $ 8.000 + 2 h × $ 5.000
    const res = await move(t, t.yanina, id, { boxId: t.b3, date: LATER, newTotal: 42000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await t.find(id)).toMatchObject({ total: 42000, paid: 42000 });
  });

  it('si la pasaron de box, alquila una máquina y vuelve al suyo, no pierde lo que pagó', async () => {
    const other = await t.turn(t.laura, { dates: ['2026-12-14'] });
    await t.yanina.patch(`/api/boxes/${t.b3}`).send({ pricePerHour: 8000 });
    await move(t, t.yanina, other, { boxId: t.b3, date: '2026-12-14', newTotal: 32000 });
    await t.pay((await t.rent(t.laura, other, 8, 9)).body.checkout);
    expect((await t.find(other)).total).toBe(37000);
    const back = await move(t, t.laura, other, { boxId: t.b2, date: '2026-12-15' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await t.find(other)).total).toBe(45000); // su turno de $ 40.000 y la hora de máquina
  });

  it('al cancelar el turno, la devolución la incluye', async () => {
    const res = await t.laura.post(`/api/bookings/${id}/cancel`);
    expect(res.body.refund.amount).toBe(50000);
  });

  it('el recordatorio de mañana dice a qué hora la tiene', async () => {
    t.ctx.mailer.sent.length = 0;
    t.ctx.setNow(new Date('2026-12-09T13:00:00Z'));
    await t.ctx.services.jobsService.sendReminders();
    expect(t.ctx.mailer.to('laura@demo.com')[0].text).toContain('Con Depiladora láser de 10:00 a 12:00.');
  });

  it('la factura cuenta por separado las horas del box y las de la máquina', async () => {
    t.ctx.setNow(new Date('2026-12-20T13:00:00Z'));
    const res = await t.yanina.get('/api/invoices?from=2026-12-10&to=2026-12-10');
    const row = res.body.rows.find((r) => r.tenant.name === 'Laura Gómez');
    expect(row).toMatchObject({ hours: 4, amount: 50000 });
    expect(row.items).toHaveLength(1);
    expect(row.items[0]).toMatchObject({
      hours: 4,
      machines: [],
      amount: 50000,
      rentals: [{ name: 'Depiladora láser', start: H(10), end: H(12), hours: 2, amount: 10000 }],
    });

    const invoice = {
      period: '2026-12',
      from: '2026-12-10',
      to: '2026-12-10',
      env: 'prueba',
      amount: 50000,
      hours: 4,
      items: row.items,
      comprobante: { docTipo: 99, docNro: 0, condicionIva: 5 },
      number: 1,
      pointOfSale: 4,
      cae: '1',
      caeDue: '2026-12-30',
    };
    const pdf = await renderInvoicesPdf([{ invoice, tenant: { name: 'Laura Gómez' }, billing: {} }], {
      compress: false,
    });
    const text = [...pdf.toString('latin1').matchAll(/<([0-9a-f]+)>/gi)]
      .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
      .join('');
    expect(text).toContain('10/12/2026, 8 a 12');
    expect(text).toContain('10/12/2026, 10 a 12');
    expect(text).toContain('40.000,00'); // el box, sin la máquina
    expect(text).toContain('5.000,00'); // el precio por hora de la máquina
  });
});

describe('quitar una máquina sin cancelar el turno', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });
  const remove = (t, who, id, start = H(10)) =>
    who.post(`/api/bookings/${id}/machines/${t.laser}/remove`).send({ start });
  const preview = async (t, who, id) =>
    (await who.get(`/api/bookings/${id}/machines/${t.laser}/refund-preview?start=${H(10)}`)).body;

  it('con anticipación se devuelve entera, por el pago de esa máquina', async () => {
    const id = await t.turn(t.laura);
    const paymentId = await t.pay((await t.rent(t.laura, id, 10, 12)).body.checkout);
    expect(await preview(t, t.laura, id)).toMatchObject({ allowed: true, amount: 10000 });
    t.ctx.mailer.sent.length = 0;

    const res = await remove(t, t.laura, id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await t.find(id)).toMatchObject({
      status: 'confirmada',
      total: 40000,
      paid: 40000,
      machines: [],
    });
    expect(t.mp.refunds).toEqual([{ paymentId, amount: 10000 }]);
    expect((await Refund.findOne({ reservation: id })).reason).toBe('maquina');
    expect(t.ctx.mailer.to('laura@demo.com')[0].text).toContain('El turno sigue en pie.');
    expect(t.ctx.mailer.to('yanina@demo.com')[0].subject).toBe('Quitó una máquina: Laura Gómez');

    // Repetirlo no devuelve dos veces, y queda libre para otra.
    expect((await remove(t, t.laura, id)).status).toBe(404);
    expect(t.mp.refunds).toHaveLength(1);
    const his = await t.turn(t.martin, { boxId: t.b3 });
    expect((await t.rent(t.martin, his, 10, 12)).status).toBe(201);
  });

  it('dos pedidos a la vez la quitan una sola vez', async () => {
    const id = await t.turn(t.laura);
    await t.pay((await t.rent(t.laura, id, 10, 12)).body.checkout);
    const res = await Promise.all([remove(t, t.laura, id), remove(t, t.laura, id)]);
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(t.mp.refunds).toHaveLength(1);
    expect((await t.find(id)).total).toBe(40000);
  });

  it('con menos anticipación no puede ella, pero sí la administración', async () => {
    const id = await t.turn(t.laura, { dates: [SOON] });
    await t.pay((await t.rent(t.laura, id, 10, 12)).body.checkout);
    expect(await preview(t, t.laura, id)).toMatchObject({ allowed: false, amount: 0 });
    const late = await remove(t, t.laura, id);
    expect(late.status).toBe(400);
    expect(late.body.error.message).toContain('Faltan menos de 7 días para el turno');
    expect((await remove(t, t.martin, id)).status).toBe(403);

    expect((await remove(t, t.yanina, id)).status).toBe(200);
    expect(t.mp.refunds).toHaveLength(1);
    expect(await t.find(id)).toMatchObject({ total: 40000, paid: 40000, machines: [] });
  });

  it('las que se sumaron al reservar van con el turno: no se quitan sueltas', async () => {
    const id = await t.turn(t.laura, { machineIds: [t.laser] });
    expect(await t.find(id)).toMatchObject({ total: 60000 });
    expect((await remove(t, t.laura, id, H(8))).status).toBe(404);
  });
});

it('una base de antes toma los ajustes nuevos con su valor inicial', async () => {
  const t = await prepare();
  await Settings.collection.updateMany({}, { $unset: { machineMinHours: '', machinesMove: '' } });
  const { settings } = (await t.laura.get('/api/settings')).body;
  expect(settings).toMatchObject({ machineMinHours: 1, machinesMove: true });
  expect((await t.yanina.patch('/api/settings').send({ machineMinHours: 0 })).status).toBe(400);
});
