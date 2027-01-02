import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs } from './helpers.js';
import { reservationDao } from '../src/DAO/mongo/reservation-mongo.dao.js';
import {
  Box,
  Checkout,
  Invoice,
  Refund,
  Reservation,
  Settings,
  User,
  WaitlistEntry,
  Window,
} from '../src/DAO/mongo/models/index.js';

/*
 * Turnos que la administradora carga cuando ya pasaron (alguien vino sin reservar), y cómo se saca uno cargado por error.
 * "Hoy" es el miércoles 25/11/2026 a las 10:00. El lunes 23 es feriado. Un turno de 4 horas sale $40.000 y la seña, la mitad.
 */
const H = (h) => h * 60;
const YESTERDAY = '2026-11-24'; // martes: en el Box 1 no hay nada
const TODAY = '2026-11-25';

/** Mercado Pago de mentira: paga, consulta y devuelve. */
function fakeMercadoPago() {
  const payments = new Map();
  const mp = { refunds: [] };
  mp.createPreference = async () => ({ id: 'pref-1', init_point: 'https://mp.test/pagar' });
  mp.getPayment = async (id) => ({ ...payments.get(String(id)) });
  mp.searchPayments = async (ref) => [...payments.values()].filter((p) => p.external_reference === ref);
  mp.refundPayment = async (paymentId, amount) => {
    mp.refunds.push({ paymentId: String(paymentId), amount });
    return { id: `dev-${mp.refunds.length}`, status: 'approved' };
  };
  /** Se paga ese cobro. Devuelve el número de pago. */
  mp.pay = (checkout, id = '9001') => {
    payments.set(id, {
      id: Number(id),
      status: 'approved',
      transaction_amount: checkout.amount,
      currency_id: 'ARS',
      external_reference: checkout.id,
    });
    return id;
  };
  return mp;
}

let ctx, mp, users, b1, b2, b3, yanina, laura;
beforeEach(async () => {
  mp = fakeMercadoPago();
  ctx = makeApp({ ARCA_MODE: 'real' }, { mp });
  const data = await seed();
  users = data.users;
  [b1, b2, b3] = data.boxes.map((b) => String(b._id));
  yanina = await loginAs(ctx.app, 'yanina');
  laura = await loginAs(ctx.app, 'laura');
});
afterEach(() => vi.restoreAllMocks());

const load = (over = {}, who = yanina) =>
  who.post('/api/bookings/admin').send({
    tenantId: String(users.laura._id),
    boxId: b1,
    date: YESTERDAY,
    start: H(8),
    end: H(12),
    charge: 'total',
    late: true,
    ...over,
  });
/** Carga uno y devuelve la reserva. */
async function loaded(over) {
  const res = await load(over);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.reservation;
}
const remove = (id, who = yanina) => who.post(`/api/bookings/${id}/remove-late`);
/** Hace algo entre que se leyó el turno y que se lo saca. */
function meanwhile(action) {
  const original = reservationDao.removeLate.bind(reservationDao);
  vi.spyOn(reservationDao, 'removeLate').mockImplementation(async (...args) => {
    await action();
    return original(...args);
  });
}
const saved = (id) => Reservation.findById(id).lean();
const mails = (who = 'laura') => ctx.mailer.to(`${who}@demo.com`);
const mine = async (who = laura) => (await who.get('/api/bookings/mine')).body.reservations.map((r) => r.id);
const stats = async () => (await yanina.get('/api/stats')).body;
const card = async (who = 'laura') => (await yanina.get(`/api/users/${users[who]._id}/summary`)).body;
const slotOf = async (date, boxId, start) => {
  const { body } = await yanina.get(`/api/agenda?from=${date}&to=${date}`);
  return body.days[0].boxes[boxId].find((i) => i.start === start);
};
/** Los mails dejan de salir. */
const breakMails = () => vi.spyOn(ctx.mailer, 'send').mockResolvedValue({ provider: 'consola', ok: false });
const notice = (id) => request(ctx.app).post(`/api/payments/mp/webhook?type=payment&data.id=${id}`).send({});
const invoice = (over = {}) =>
  Invoice.create({
    period: '2026-11-01..2026-11-24',
    from: '2026-11-01',
    to: '2026-11-24',
    tenant: users.laura._id,
    env: 'real',
    status: 'emitida',
    amount: 40000,
    reservations: [],
    comprobante: {},
    fingerprint: 'x',
    ...over,
  });

describe('cargar un turno que ya pasó', () => {
  it('sin decirlo sigue todo igual: uno que ya empezó no está libre', async () => {
    for (const over of [{ late: undefined }, { late: false }, { late: undefined, date: TODAY }]) {
      const res = await load(over);
      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe('Ese horario ya no está libre.');
    }
    expect(mails()).toHaveLength(0);
  });

  it('queda confirmado, marcado y al precio de hoy; en la agenda figura quién vino', async () => {
    await User.updateOne({ _id: users.laura._id }, { agreedPrice: 8000 });
    expect(await slotOf(YESTERDAY, b1, H(8))).toMatchObject({ kind: 'libre', past: true });
    const res = await load();
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('invoiced');
    expect(res.body.reservation).toMatchObject({
      late: true,
      byAdmin: true,
      status: 'confirmada',
      fulfilled: true,
      total: 32000,
      paid: 32000,
      balance: 0,
      box: { name: 'Box 1' },
    });
    expect((await saved(res.body.reservation.id)).payments).toMatchObject([
      { kind: 'total', method: 'efectivo', amount: 32000, status: 'aprobado' },
    ]);
    expect(await slotOf(YESTERDAY, b1, H(8))).toMatchObject({
      kind: 'reserva',
      reservation: { tenant: { name: 'Laura Gómez' } },
    });
    expect(await mine()).toContain(res.body.reservation.id);
  });

  it('el mail no habla de una reserva por venir: dice el turno, lo abonado y qué hacer si no es suyo', async () => {
    await loaded({ charge: 'sena' });
    expect(mails()).toHaveLength(1);
    const [{ subject, text }] = mails();
    expect(subject).toBe('Anotamos un turno tuyo · Mar 24/11, 8 a 12 h');
    expect(text).toContain('\nBox 1 · Martes 24 de noviembre · 08:00 a 12:00\n');
    expect(text).toContain('Abonado: $20.000 en efectivo.\nSaldo: $20.000.\n');
    expect(text).toContain('¿No es tuyo? Avisale a la administración.');
    expect(text).not.toMatch(/reservaron|te esperamos/i);
    expect((await yanina.post('/api/stats/reminders')).body).toEqual({ sent: 0, failed: 0 });
    expect(mails()).toHaveLength(1);
  });

  it('también uno que está en curso; si todavía no empezó, se reserva como siempre', async () => {
    const now = await loaded({ date: TODAY, tenantId: String(users.martin._id) });
    expect(now).toMatchObject({ late: true, fulfilled: false });
    const later = await loaded({ date: TODAY, start: H(12), end: H(16) });
    expect(later).not.toHaveProperty('late');
    expect(mails()[0].subject).toBe('Te reservaron un turno · Mié 25/11, 12 a 16 h');
  });

  it('hasta 365 días para atrás', async () => {
    expect((await load({ date: '2025-11-25' })).status).toBe(201);
    const res = await load({ date: '2025-11-24' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/hace más de un año/);
  });

  it('tiene que ser uno de la agenda y no pisar nada', async () => {
    const day = (date) => ({ box: b1, date, start: H(10), end: H(12) });
    for (const over of [
      { end: H(10) }, // no es un turno de la grilla
      { boxId: b2, start: H(12), end: H(16) }, // lo tenía Martín
      { date: '2026-11-23' }, // feriado
      { date: '2026-11-22' }, // domingo
    ]) {
      const res = await load(over);
      expect(res.status, JSON.stringify(over)).toBe(409);
      expect(res.body.error.message).toMatch(/^Ese horario ya no está vacío\./);
    }
    // Lo que usó ella tampoco, hasta que libera el bloqueo.
    const { body } = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b1, date: YESTERDAY, start: H(10), end: H(14) });
    expect((await load()).status).toBe(409);
    await yanina.delete(`/api/agenda/blocks/${body.block.id}`);
    expect((await load()).status).toBe(201);
    // Un rato publicado aparte sí, aunque el día haya estado cerrado.
    await Window.create(day('2026-11-22'));
    expect((await load({ ...day('2026-11-22'), box: undefined })).status).toBe(201);
    await Box.updateOne({ _id: b3 }, { active: false });
    expect((await load({ boxId: b3 })).status).toBe(404);
  });

  it('desde dos pestañas a la vez, queda uno solo', async () => {
    const results = await Promise.all([load(), load({ tenantId: String(users.martin._id) }), load()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await Reservation.countDocuments({ box: b1, date: YESTERDAY })).toBe(1);
    expect(mails().length + mails('martin').length).toBe(1);
  });

  it('solo la administradora, y para alguien con la cuenta aprobada', async () => {
    expect((await load({}, laura)).status).toBe(403);
    expect((await load({ tenantId: String(users.carolina._id) })).status).toBe(400);
    expect((await load({ late: 'sí' })).status).toBe(400);
  });

  it('suma en el Resumen, en la ficha y en lo que falta facturar', async () => {
    const before = [await stats(), await card()];
    const r = await loaded();
    const after = [await stats(), await card()];
    expect(after[0].income - before[0].income).toBe(40000);
    expect(after[0].count - before[0].count).toBe(1);
    expect(after[0].occupancy).toBeGreaterThan(before[0].occupancy);
    expect(after[1].paid - before[1].paid).toBe(40000);
    expect(after[1].hours - before[1].hours).toBe(4);
    const { rows } = (await yanina.get('/api/invoices?from=2026-11-24&to=2026-11-24')).body;
    expect(rows.find((x) => x.tenant.name === 'Laura Gómez').reservations).toEqual([r.id]);
  });

  it('dice si el mail salió: es lo único que le avisa a la profesional', async () => {
    expect((await load()).body.mailed).toBe(true);
    breakMails();
    const res = await load({ start: H(12), end: H(16) });
    expect([res.status, res.body.mailed]).toEqual([201, false]);
  });

  it.each([
    ['uno que ya pasó', {}],
    ['uno por venir', { date: '2026-12-10', late: undefined }],
  ])('si el precio cambió con la ventana abierta, no se carga y dice el de ahora: %s', async (_n, slot) => {
    const shown = { total: 40000, deposit: 20000 }; // lo que mostraba la ventana
    const attempt = async (over) => {
      const { status, body } = await load({ ...slot, ...over });
      return [status, body.error?.message ?? body.reservation.paid];
    };
    await yanina.patch(`/api/boxes/${b1}`).send({ pricePerHour: 12000 });
    for (const charge of ['total', 'nada'])
      expect(await attempt({ ...shown, charge })).toEqual([
        409,
        'El precio cambió recién: ahora el turno sale $48.000. Revisalo.',
      ]);
    await yanina.patch('/api/settings').send({ depositPct: 30 });
    const before = { total: 48000, deposit: 24000, charge: 'sena' };
    expect(await attempt(before)).toEqual([409, 'La seña cambió recién: ahora es de $14.400. Revisala.']);
    expect(mails()).toHaveLength(0);
    // Con lo de ahora, sí. La página de antes no dice qué mostraba: se carga como siempre.
    expect(await attempt({ ...before, deposit: 14400 })).toEqual([201, 14400]);
    expect(await attempt({ ...slot, start: H(12), end: H(16), charge: 'sena' })).toEqual([201, 14400]);
  });

  it('avisa si esa fecha ya se le había facturado', async () => {
    const invoiced = async (over) => {
      const { body } = await load(over);
      expect(body.reservation?.late, JSON.stringify(body)).toBe(true);
      await Reservation.deleteOne({ _id: body.reservation.id });
      return body.invoiced;
    };
    await invoice({ tenant: users.martin._id });
    await invoice({ env: 'prueba' });
    await invoice({ period: '2026-11-20..2026-11-23', from: '2026-11-20', to: '2026-11-23' });
    await invoice({
      period: '2026-11-24..2026-11-24#nc-1',
      status: 'anulada',
      from: YESTERDAY,
      to: YESTERDAY,
    });
    expect(await invoiced()).toBeUndefined();
    await invoice();
    expect(await invoiced()).toBe(true);
    expect(await invoiced({ date: TODAY })).toBeUndefined();
    // Las de antes no traen las fechas: salen de su clave.
    await invoice({ period: '2026-10', from: undefined, to: undefined });
    expect(await invoiced({ date: '2026-10-31' })).toBe(true);
    expect(await invoiced({ date: '2026-09-30' })).toBeUndefined();
  });
});

describe('el saldo de un turno cargado después', () => {
  it('es una deuda como las demás: con tope, no reserva otro hasta que lo paga por Mercado Pago', async () => {
    await Reservation.deleteMany({ tenant: users.laura._id });
    await Settings.updateOne({}, { maxBalances: 2 });
    const r = await loaded({ charge: 'nada' });
    expect(mails()[0].text).toContain('Todavía no está abonado.\nSaldo: $40.000.\n');
    expect(await card()).toMatchObject({ debt: 40000, paid: 0 });
    expect((await stats()).overdueDebt).toBeGreaterThanOrEqual(40000);
    const book = () =>
      laura.post('/api/bookings').send({
        boxId: b1,
        dates: ['2026-12-10'],
        start: H(8),
        end: H(12),
        payType: 'total',
        acceptTerms: true,
        termsVersion: 1,
      });
    expect((await book()).body.error.message).toMatch(/saldo de un turno que ya pasó/);
    const { checkout } = (await laura.post(`/api/bookings/${r.id}/balance`).send({})).body;
    await notice(mp.pay(checkout));
    expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
    expect((await book()).status).toBe(201);
  });

  it('el de hoy es de un turno que ya pasó apenas termina, en todas las pantallas igual', async () => {
    await Reservation.deleteMany({});
    const r = await loaded({ date: TODAY, charge: 'nada' });
    const seen = async () => {
      const { overdueDebt, debtTotal, balances } = await stats();
      const { users: list } = (await yanina.get('/api/users')).body;
      const { overdueDebt: hers } = list.find((u) => u.name === 'Laura Gómez');
      return { debtTotal, resumen: overdueDebt, profesionales: hers, pagos: balances[0].fulfilled };
    };
    expect(await seen()).toEqual({ debtTotal: 40000, resumen: 0, profesionales: 0, pagos: false });
    ctx.setNow(new Date('2026-11-25T12:01:00-03:00'));
    expect(await seen()).toEqual({ debtTotal: 40000, resumen: 40000, profesionales: 40000, pagos: true });
    expect(await saved(r.id)).toMatchObject({ date: TODAY, end: H(12) });
  });

  it('o lo registra la administradora, si se lo pagan en mano', async () => {
    const r = await loaded({ charge: 'sena' });
    expect((await yanina.post(`/api/bookings/${r.id}/balance`).send({})).status).toBe(200);
    expect((await saved(r.id)).payments.map((p) => [p.kind, p.method])).toEqual([
      ['sena', 'efectivo'],
      ['saldo', 'efectivo'],
    ]);
  });
});

describe('sacar un turno que se cargó por error', () => {
  it('queda como si no hubiera estado: agenda, Resumen, ficha, facturación, Mis reservas y lo que pagó', async () => {
    const before = [await stats(), await card(), await mine()];
    const r = await loaded({ charge: 'sena' });
    await yanina.post(`/api/bookings/${r.id}/balance`).send({});
    const res = await remove(r.id);
    expect(res.status).toBe(200);
    expect(res.body.reservation).toMatchObject({
      id: r.id,
      status: 'cancelada',
      late: true,
      paid: 0,
      cancel: { by: 'admin', refund: 0, refunded: true, rule: 'Se había cargado por error.' },
    });
    const doc = await saved(r.id);
    expect(doc.payments.map((p) => [p.amount, p.status])).toEqual([
      [20000, 'anulado'],
      [20000, 'anulado'],
    ]);
    expect([await stats(), await card(), await mine()]).toEqual(before);
    expect(await slotOf(YESTERDAY, b1, H(8))).toMatchObject({ kind: 'libre', past: true });
    const view = (await yanina.get('/api/invoices?from=2026-11-24&to=2026-11-24')).body;
    expect(view.rows.some((x) => x.tenant.name === 'Laura Gómez')).toBe(false);
    expect((await yanina.get('/api/invoices?from=2026-11-01&to=2026-11-24')).body.kept).toEqual([]);
    expect(await Refund.countDocuments()).toBe(0);
  });

  it('le avisa por mail, y el horario se puede cargar de nuevo a quien era', async () => {
    const r = await loaded();
    await remove(r.id);
    expect(mails().map((m) => m.subject)).toEqual([
      'Anotamos un turno tuyo · Mar 24/11, 8 a 12 h',
      'Sacamos un turno que te habíamos anotado · Mar 24/11, 8 a 12 h',
    ]);
    expect(mails()[1].text).toMatch(
      /por error[\s\S]*\nBox 1 · Martes 24 de noviembre[\s\S]*No tenés que hacer nada/,
    );
    await loaded({ tenantId: String(users.martin._id) });
    expect(mails('martin')).toHaveLength(1);
  });

  it('solo los que cargó ella, una sola vez', async () => {
    const r = await loaded();
    expect((await remove(r.id, laura)).status).toBe(403);
    const [a, b] = await Promise.all([remove(r.id), remove(r.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await remove(r.id)).body.error.message).toBe('Ese turno ya lo habías sacado.');
    expect(mails().filter((m) => m.subject.startsWith('Sacamos'))).toHaveLength(1);

    const past = await Reservation.findOne({ tenant: users.martin._id, date: YESTERDAY });
    const hers = await remove(past._id);
    expect(hers.status).toBe(400);
    expect(hers.body.error.message).toBe('Solo se saca un turno que cargaste vos y que ya empezó.');
    expect((await saved(past._id)).status).toBe('confirmada');
    expect((await remove('0'.repeat(24))).status).toBe(404);
    // Ni la profesional ni ella lo pueden cancelar: ya pasó.
    const other = await loaded({ start: H(12), end: H(16) });
    for (const who of [laura, yanina])
      expect((await who.post(`/api/bookings/${other.id}/cancel`).send({})).status).toBe(400);
  });

  it('dice si el mail salió', async () => {
    const [a, b] = [await loaded(), await loaded({ start: H(12), end: H(16) })];
    expect((await remove(a.id)).body.mailed).toBe(true);
    breakMails();
    const res = await remove(b.id);
    expect([res.status, res.body.mailed]).toEqual([200, false]);
  });

  it('con un pago por Mercado Pago, no', async () => {
    const r = await loaded({ charge: 'sena' });
    const { checkout } = (await laura.post(`/api/bookings/${r.id}/balance`).send({})).body;
    await notice(mp.pay(checkout));
    const res = await remove(r.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/pago por Mercado Pago: no se puede sacar/);
    expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
  });

  it('si lo estaba pagando por Mercado Pago, lo que entra después le vuelve entero', async () => {
    const r = await loaded({ charge: 'sena' });
    const { checkout } = (await laura.post(`/api/bookings/${r.id}/balance`).send({})).body;
    expect((await remove(r.id)).status).toBe(200);
    expect((await notice(mp.pay(checkout))).status).toBe(200);
    expect(mp.refunds).toEqual([{ paymentId: '9001', amount: 20000 }]);
    expect(await saved(r.id)).toMatchObject({ status: 'cancelada', paid: 0 });
    expect((await Checkout.findById(checkout.id)).status).toBe('saldo_de_mas');
    expect(mails().find((m) => m.subject === 'Te devolvemos $20.000').text).toContain(
      '(ese turno se había anotado por error)',
    );
  });

  it.each([
    ['emitida', /primero anulala, desde Facturación/],
    ['incierta', /primero resolvela, desde Facturación/],
    ['revisar', /primero resolvela, desde Facturación/],
  ])('en una factura %s, no', async (status, text) => {
    const r = await loaded();
    const doc = await invoice({ status, reservations: [r.id] });
    const res = await remove(r.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(text);
    expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
    // Anulada la factura, se puede.
    await Invoice.updateOne({ _id: doc._id }, { status: 'anulada' });
    expect((await remove(r.id)).status).toBe(200);
  });

  it('una factura de prueba no lo traba cuando ya se factura de verdad', async () => {
    const r = await loaded();
    await invoice({ env: 'prueba', reservations: [r.id] });
    expect((await remove(r.id)).status).toBe(200);
  });

  it('a quien esperaba ese horario no se le avisa: ya pasó', async () => {
    const r = await loaded({ date: TODAY });
    await WaitlistEntry.create({ user: users.martin._id, box: b1, date: TODAY, start: H(8), end: H(12) });
    await remove(r.id);
    await ctx.services.jobsService.notifyOpened();
    expect(mails('martin')).toHaveLength(0);
  });
});

describe('sacar uno que cargó antes de que empezara', () => {
  const at = (time, date = TODAY) => ctx.setNow(new Date(`${date}T${time}:00-03:00`));
  /** A las 7:50 le carga a Laura el turno de hoy a las 8. A las 8:10 se da cuenta de que no era para ella. */
  async function mistaken(over) {
    at('07:50');
    const r = await loaded({ late: undefined, date: TODAY, charge: 'nada', ...over });
    expect(r).not.toHaveProperty('late');
    return r;
  }

  it('cuando ya empezó se saca igual que los otros, y no queda en ningún lado', async () => {
    at('08:10');
    const before = [await stats(), await card(), await mine()];
    const r = await mistaken();
    const early = await remove(r.id);
    expect(early.status).toBe(400); // todavía no empezó: se cancela, como cualquiera
    expect(early.body.error.message).toBe('Solo se saca un turno que cargaste vos y que ya empezó.');
    at('08:10');
    expect((await yanina.post(`/api/bookings/${r.id}/cancel`).send({})).status).toBe(400);
    const res = await remove(r.id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.reservation).toMatchObject({ status: 'cancelada', late: true, paid: 0 });
    expect([await stats(), await card(), await mine()]).toEqual(before);
    expect(mails().at(-1).subject).toBe('Sacamos un turno que te habíamos anotado · Mié 25/11, 8 a 12 h');
    await loaded({ date: TODAY, tenantId: String(users.martin._id) }); // y se lo carga a quien era
    // Al otro día no está para facturar.
    at('10:00', '2026-11-26');
    const { rows } = (await yanina.get(`/api/invoices?from=${TODAY}&to=${TODAY}`)).body;
    expect(rows.map((x) => x.tenant.name)).toEqual(expect.not.arrayContaining(['Laura Gómez']));
  });

  it('si ya lo habían cancelado, dice eso y no que lo había sacado', async () => {
    const r = await mistaken();
    await laura.post(`/api/bookings/${r.id}/cancel`).send({});
    at('08:10');
    const res = await remove(r.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Ese turno ya está cancelado.');
    expect((await saved(r.id)).late).toBeUndefined(); // esa cancelación sigue en su historial
  });

  it('si pagó algo por Mercado Pago, no', async () => {
    const r = await mistaken();
    const { checkout } = (await laura.post(`/api/bookings/${r.id}/balance`).send({})).body;
    await notice(mp.pay(checkout));
    at('08:10');
    expect((await remove(r.id)).status).toBe(409);
    expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
  });

  describe('si antes lo había pasado a un consultorio más barato', () => {
    /** Le anota $40.000 en efectivo y lo pasa a uno de $20.000: queda la mitad para devolverle en mano. */
    async function moved() {
      await Box.updateOne({ _id: b2 }, { pricePerHour: 5000 });
      const r = await mistaken({ charge: 'total' });
      const to = { boxId: b2, date: TODAY, start: H(8), end: H(12), newTotal: 20000, requested: true };
      const res = await yanina.post(`/api/bookings/${r.id}/reschedule`).send(to);
      expect(res.body.reservation, JSON.stringify(res.body)).toMatchObject({ total: 20000, paid: 20000 });
      const refund = await Refund.findOne({ reservation: r.id });
      expect(refund).toMatchObject({ amount: 20000, method: 'manual', status: 'pendiente' });
      at('08:10');
      return { r, refund };
    }

    it('no le queda para devolver una plata que nunca cobró', async () => {
      const { r } = await moved();
      expect((await remove(r.id)).status).toBe(200);
      expect((await yanina.get('/api/refunds')).body.refunds).toEqual([]);
      const { in: entered, out } = (await yanina.get('/api/payments/history?month=2026-11')).body;
      expect(out).toBe(0);
      await Reservation.deleteOne({ _id: r.id });
      expect((await yanina.get('/api/payments/history?month=2026-11')).body.in).toBe(entered);
    });

    it.each([
      ['ya', (done) => done()],
      ['justo mientras lo sacaba', (done) => meanwhile(done)],
    ])('si %s se la devolvió, no se puede sacar: la plata se movió de verdad', async (_when, act) => {
      const { r, refund } = await moved();
      await act(() => yanina.post(`/api/refunds/${refund._id}/done`).then(({ status }) => status));
      const res = await remove(r.id);
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.error.message).toMatch(/^Ya le devolviste plata de ese turno/);
      expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 20000 });
      expect(await Refund.findById(refund._id)).toMatchObject({ status: 'hecha', amount: 20000 });
    });
  });
});

describe('si algo cambia justo mientras lo saca', () => {
  it('el pago de Mercado Pago que entra en el medio vale: no lo saca ni se pierde la plata', async () => {
    const r = await loaded({ charge: 'sena' });
    const { checkout } = (await laura.post(`/api/bookings/${r.id}/balance`).send({})).body;
    meanwhile(() => notice(mp.pay(checkout)));
    expect((await remove(r.id)).status).toBe(409);
    const doc = await saved(r.id);
    expect(doc).toMatchObject({ status: 'confirmada', paid: 40000 });
    expect(doc.payments.map((p) => [p.method, p.status])).toEqual([
      ['efectivo', 'aprobado'],
      ['mp', 'aprobado'],
    ]);
  });

  it('un saldo registrado en el medio, también', async () => {
    const r = await loaded({ charge: 'sena' });
    meanwhile(() => yanina.post(`/api/bookings/${r.id}/balance`).send({}));
    expect((await remove(r.id)).status).toBe(409);
    expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
  });

  it('si en el medio entró en una factura, no lo saca', async () => {
    const r = await loaded();
    meanwhile(() => invoice({ status: 'incierta', reservations: [r.id] }));
    const res = await remove(r.id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/^Ese turno está en una factura sin confirmar/);
    expect(await saved(r.id)).toMatchObject({ status: 'confirmada', paid: 40000 });
  });
});
