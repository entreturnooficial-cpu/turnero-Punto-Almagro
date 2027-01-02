import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Notification, Reservation, WaitlistEntry } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;
const cell = (agenda, date, boxId) => agenda.days.find((d) => d.date === date).boxes[boxId];

async function prepare() {
  const ctx = makeApp();
  const data = await seed();
  const [b1, b2, b3] = data.boxes.map((b) => String(b._id));
  return {
    ctx,
    data,
    b1,
    b2,
    b3,
    laura: await loginAs(ctx.app, 'laura'),
    martin: await loginAs(ctx.app, 'martin'),
    yanina: await loginAs(ctx.app, 'yanina'),
  };
}

describe('campanita y mails enviados', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('muestra los avisos del usuario y los marca como leídos', async () => {
    const res = await t.yanina.get('/api/notifications');
    expect(res.body.unread).toBe(2);
    expect(res.body.notifications.map((n) => n.text)).toContain('Nueva solicitud de acceso: Carolina Díaz');
    expect((await t.yanina.post('/api/notifications/read')).status).toBe(204);
    expect((await t.yanina.get('/api/notifications')).body.unread).toBe(0);
    expect((await t.laura.get('/api/notifications')).body.notifications).toHaveLength(0);
  });

  it('si dice hasta cuál se le mostró, el que llegó después sigue sin leer', async () => {
    const [last, before] = await Notification.find({ user: t.data.users.yanina._id }).sort({ createdAt: -1 });
    const at = { createdAt: new Date(last.createdAt - 60_000) };
    await Notification.collection.updateOne({ _id: before._id }, { $set: at }); // con Mongoose, esa fecha no se puede cambiar
    const shown = (await t.yanina.get('/api/notifications')).body.notifications;
    const read = (until) => t.yanina.post('/api/notifications/read').send({ until });
    expect((await read(shown[1].createdAt)).status).toBe(204);
    const left = (await t.yanina.get('/api/notifications')).body;
    expect(left.unread).toBe(1);
    expect(left.notifications.map((n) => n.read)).toEqual([false, true]);
    expect((await read('ayer')).status).toBe(400);
  });

  it('la admin ve los mails enviados; un inquilino no', async () => {
    const r = await Reservation.findOne({ tenant: t.data.users.martin._id, date: '2026-12-03' });
    await t.martin.post(`/api/bookings/${r._id}/cancel`);
    const res = await t.yanina.get(`/api/notifications/emails?userId=${t.data.users.martin._id}`);
    expect(res.body.emails).toHaveLength(1);
    expect(res.body.emails[0]).toMatchObject({
      to: 'martin@demo.com',
      subject: 'Reserva cancelada · Jue 3/12, 16 a 20 h',
    });
    expect((await t.laura.get('/api/notifications/emails')).status).toBe(403);
  });
});

describe('lista de espera', () => {
  let t;
  const waitFor = (agent, boxId, date, start, end) =>
    agent.post('/api/waitlist/toggle').send({ boxId, date, start: H(start), end: H(end) });

  beforeEach(async () => {
    t = await prepare();
  });

  it('anotarse marca el horario en la agenda; tocar de nuevo saca de la lista', async () => {
    expect((await waitFor(t.martin, t.b2, '2026-12-01', 8, 12)).body.waiting).toBe(true);
    const ag = await t.martin.get('/api/agenda?from=2026-12-01&to=2026-12-01');
    expect(cell(ag.body, '2026-12-01', t.b2)[0]).toMatchObject({ kind: 'ocupado', waiting: true });
    expect((await t.martin.get('/api/waitlist/mine')).body.entries).toHaveLength(1);
    expect((await waitFor(t.martin, t.b2, '2026-12-01', 8, 12)).body.waiting).toBe(false);
    expect(await WaitlistEntry.countDocuments()).toBe(0);
  });

  it('avisa también cuando alguien cancela o Yanina libera un bloqueo', async () => {
    await waitFor(t.laura, t.b1, '2026-12-03', 16, 20);
    const r = await Reservation.findOne({ tenant: t.data.users.martin._id, date: '2026-12-03' });
    await t.martin.post(`/api/bookings/${r._id}/cancel`);
    expect(t.ctx.mailer.to('laura@demo.com').at(-1).subject).toBe(
      '¡Se liberó un horario que esperabas! · Jue 3/12, 16 a 20 h',
    );

    await waitFor(t.martin, t.b1, '2026-12-01', 8, 12);
    const ag = await t.yanina.get('/api/agenda?from=2026-12-01&to=2026-12-01');
    const block = cell(ag.body, '2026-12-01', t.b1).find((i) => i.kind === 'bloqueo');
    await t.yanina.delete(`/api/agenda/blocks/${block.blockId}`);
    expect(t.ctx.mailer.to('martin@demo.com').at(-1).text).toContain('· 08:00 a 12:00');
  });

  it('no avisa si lo liberado no toca el horario esperado', async () => {
    await waitFor(t.martin, t.b2, '2026-12-01', 8, 12);
    await t.yanina
      .post('/api/agenda/blocks')
      .send({ boxId: t.b2, date: '2026-12-01', start: H(16), end: H(20) });
    const ag = await t.yanina.get('/api/agenda?from=2026-12-01&to=2026-12-01');
    const block = cell(ag.body, '2026-12-01', t.b2).find((i) => i.kind === 'bloqueo');
    await t.yanina.delete(`/api/agenda/blocks/${block.blockId}`);
    expect(t.ctx.mailer.to('martin@demo.com')).toHaveLength(0);
    expect(await WaitlistEntry.countDocuments()).toBe(1);
  });

  it('solo inquilinos aprobados y horarios por venir', async () => {
    expect((await waitFor(t.martin, t.b2, '2026-11-24', 12, 16)).status).toBe(400);
    expect((await waitFor(t.yanina, t.b2, '2026-12-01', 8, 12)).status).toBe(403);
    const caro = await loginAs(t.ctx.app, 'carolina');
    expect((await waitFor(caro, t.b2, '2026-12-01', 8, 12)).status).toBe(403);
  });
});

describe('reserva cargada por Yanina', () => {
  let t;
  const adminBook = (extra) =>
    t.yanina.post('/api/bookings/admin').send({
      tenantId: String(t.data.users.sofia._id),
      boxId: t.b2,
      date: '2026-11-28',
      start: H(8),
      end: H(12),
      charge: 'sena',
      method: 'efectivo',
      ...extra,
    });

  beforeEach(async () => {
    t = await prepare();
  });

  it('queda confirmada con lo cobrado y le avisa al inquilino', async () => {
    const res = await adminBook();
    expect(res.status).toBe(201);
    expect(res.body.reservation).toMatchObject({
      status: 'confirmada',
      byAdmin: true,
      paid: 20000,
      balance: 20000,
      method: 'efectivo',
    });
    const mail = t.ctx.mailer.to('sofia@demo.com')[0];
    expect(mail.subject).toBe('Te reservaron un turno · Sáb 28/11, 8 a 12 h');
    expect(mail.text).toContain('Abonado: $20.000 en efectivo.');
    expect(mail.text).toContain('Saldo: $20.000.');
  });

  it('sin cobrar queda todo como saldo', async () => {
    const res = await adminBook({ charge: 'nada' });
    expect(res.body.reservation).toMatchObject({ paid: 0, balance: 40000 });
    expect(t.ctx.mailer.to('sofia@demo.com')[0].text).toContain('Todavía no está abonado.');
  });

  it('respeta la agenda y solo para inquilinos aprobados', async () => {
    expect((await adminBook({ boxId: t.b3 })).status).toBe(409); // ocupado por Martín
    expect((await adminBook({ tenantId: String(t.data.users.carolina._id) })).status).toBe(400);
    expect((await t.laura.post('/api/bookings/admin').send({})).status).toBe(403);
  });
});

describe('tareas automáticas', () => {
  let t;
  beforeEach(async () => {
    t = await prepare();
  });

  it('vence las reservas no pagadas a tiempo y avisa a la lista de espera', async () => {
    const booked = await t.laura.post('/api/bookings').send({
      boxId: t.b2,
      dates: ['2026-11-26'],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
    });
    await t.martin
      .post('/api/waitlist/toggle')
      .send({ boxId: t.b2, date: '2026-11-26', start: H(8), end: H(12) });
    const jobs = t.ctx.services.jobsService;

    expect(await jobs.expireHolds()).toBe(0); // todavía está en plazo
    t.ctx.setNow(new Date(FIXED_NOW.getTime() + 16 * 60 * 1000));
    expect(await jobs.expireHolds()).toBe(1);
    expect((await Reservation.findById(booked.body.reservations[0].id)).status).toBe('vencida');
    expect(t.ctx.mailer.to('martin@demo.com')[0].subject).toMatch(/^¡Se liberó un horario que esperabas!/);
    expect(await jobs.expireHolds()).toBe(0);
  });

  it('manda el recordatorio del día anterior una sola vez, con el saldo si queda', async () => {
    t.ctx.setNow(new Date('2026-11-27T13:00:00Z')); // viernes: mañana sábado 28
    const res = await t.yanina.post('/api/stats/reminders');
    expect(res.body.sent).toBe(1);
    const mail = t.ctx.mailer.to('martin@demo.com')[0];
    expect(mail.subject).toBe('Recordatorio: mañana tenés turno · Sáb 28/11, 8 a 12 h');
    expect(mail.text).toContain('Tenés un saldo pendiente de $20.000.');
    expect((await t.yanina.post('/api/stats/reminders')).body.sent).toBe(0);
    expect((await t.laura.post('/api/stats/reminders')).status).toBe(403);
  });
});

describe('resumen de la administradora', () => {
  it('calcula ingresos, ocupación y lo que hay para revisar', async () => {
    const t = await prepare();
    const res = await t.yanina.get('/api/stats');
    expect(res.status).toBe(200);
    const s = res.body;
    expect(s.monthLabel).toBe('noviembre');
    expect(s.income).toBe(160000);
    expect(s.byBox.map((x) => x.income)).toEqual([40000, 60000, 60000]);
    expect(s.count).toBe(5);
    // 1.200 min reservados sobre 10.440 ofrecidos esta semana (el lunes 23/11 es feriado)
    expect(s.occupancy).toBe(11);
    expect(s.toVerify).toBeUndefined();
    expect(s.pendingUsers.map((u) => u.name)).toEqual(['Carolina Díaz']);
    // También el de un turno que ya pasó (24/11): la deuda sigue.
    expect(s.balances.map((r) => r.date)).toEqual(['2026-11-24', '2026-11-28', '2026-12-01', '2026-12-04']);
    expect(s.refunds.map((r) => r.cancel.refund)).toEqual([20000]);
    expect(s.next.map((r) => r.date)).toEqual(['2026-11-25', '2026-11-27', '2026-11-28', '2026-12-01']);
    expect(s.next[0].tenant.name).toBe('Sofía Benítez');
    expect((await t.laura.get('/api/stats')).status).toBe(403);
  });
});
