import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs, FIXED_NOW } from './helpers.js';
import { Reservation } from '../src/DAO/mongo/models/index.js';
import { User } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;
const cell = (agenda, date, boxId) => agenda.days.find((d) => d.date === date).boxes[boxId];
/** Fecha ISO n días después. */
const addDays = (iso, n) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

describe('reservas', () => {
  let ctx;
  let data;
  let b1;
  let b2;
  let laura;
  const body = (extra = {}) => ({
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

  beforeEach(async () => {
    ctx = makeApp();
    data = await seed();
    [b1, b2] = data.boxes.map((b) => String(b._id));
    laura = await loginAs(ctx.app, 'laura');
  });

  it('reserva un turno libre con el precio del servidor y lo retiene 15 minutos', async () => {
    const res = await laura.post('/api/bookings').send(body());
    expect(res.status).toBe(201);
    expect(res.body.amountDue).toBe(40000);
    const [r] = res.body.reservations;
    expect(r).toMatchObject({
      status: 'pendiente_pago',
      total: 40000,
      paid: 0,
      balance: 40000,
      termsVersionAccepted: 1,
    });
    expect(r.box.name).toBe('Box 2');
    expect(new Date(r.holdUntil).getTime()).toBe(FIXED_NOW.getTime() + 15 * 60 * 1000);

    // Ya no está libre para los demás
    const martin = await loginAs(ctx.app, 'martin');
    const ag = await martin.get('/api/agenda?from=2026-11-26&to=2026-11-26');
    expect(cell(ag.body, '2026-11-26', b2)[0]).toEqual({ kind: 'ocupado', start: H(8), end: H(12) });
  });

  it('la seña es el 50 % del total', async () => {
    const res = await laura.post('/api/bookings').send(body({ payType: 'sena', method: 'mp' }));
    expect(res.body.amountDue).toBe(20000);
  });

  it('no acepta precios ni estados desde el cliente', async () => {
    const res = await laura.post('/api/bookings').send({ ...body(), total: 1, status: 'confirmada' });
    expect(res.status).toBe(400);
  });

  it('exige aceptar los términos vigentes (RN05)', async () => {
    const sin = await laura.post('/api/bookings').send(body({ acceptTerms: false }));
    expect(sin.status).toBe(400);
    expect(sin.body.error.message).toBe('Tenés que aceptar los términos y condiciones para reservar.');
    const vieja = await laura.post('/api/bookings').send(body({ termsVersion: 2 }));
    expect(vieja.status).toBe(409);
  });

  it('solo reservan inquilinos aprobados (RN01)', async () => {
    const caro = await loginAs(ctx.app, 'carolina');
    expect((await caro.post('/api/bookings').send(body())).status).toBe(403);
    const yanina = await loginAs(ctx.app, 'yanina');
    expect((await yanina.post('/api/bookings').send(body())).status).toBe(403);
    await User.updateOne({ email: 'laura@demo.com' }, { status: 'suspendido' });
    expect((await laura.post('/api/bookings').send(body())).status).toBe(403);
    expect((await request(ctx.app).post('/api/bookings').send(body())).status).toBe(401);
  });

  it('no reserva sobre bloqueos, fuera de la grilla ni en el pasado (RN02, RN03)', async () => {
    const bloqueado = await laura.post('/api/bookings').send(body({ boxId: b1 }));
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error.message).toBe(
      'El horario del Jueves 26 de noviembre ya no está disponible. Elegí otro.',
    );
    expect((await laura.post('/api/bookings').send(body({ end: H(10) }))).status).toBe(409);
    expect((await laura.post('/api/bookings').send(body({ dates: ['2026-11-25'] }))).status).toBe(409);
  });

  it('reserva el rato libre publicado (extra)', async () => {
    const res = await laura.post('/api/bookings').send(body({ boxId: b1, start: H(14), end: H(16) }));
    expect(res.status).toBe(201);
    expect(res.body.amountDue).toBe(20000);
  });

  it('reserva fija semanal: crea todas las fechas juntas con el mismo grupo', async () => {
    const res = await laura
      .post('/api/bookings')
      .send(body({ dates: ['2026-11-30', '2026-12-07', '2026-12-14'], start: H(12), end: H(16) }));
    expect(res.status).toBe(201);
    expect(res.body.reservations).toHaveLength(3);
    expect(res.body.amountDue).toBe(120000);
    const groups = new Set(res.body.reservations.map((r) => r.groupId));
    expect(groups.size).toBe(1);
    expect([...groups][0]).toBeTruthy();
  });

  it('días sueltos («Agregar días»): lunes y martes del mismo consultorio y horario en un solo pago', async () => {
    const res = await laura
      .post('/api/bookings')
      .send(body({ dates: ['2026-11-30', '2026-12-01'], start: H(12), end: H(16) }));
    expect(res.status).toBe(201);
    expect(res.body.reservations.map((r) => r.date)).toEqual(['2026-11-30', '2026-12-01']);
    expect(res.body.amountDue).toBe(80000);
    expect(new Set(res.body.reservations.map((r) => r.groupId)).size).toBe(1);
    // Un solo cobro por los dos días.
    expect(res.body.checkout.amount).toBe(80000);
  });

  it('si una fecha de la serie está ocupada no crea ninguna', async () => {
    const res = await laura
      .post('/api/bookings')
      .send(body({ boxId: b1, dates: ['2026-11-26', '2026-12-03'], start: H(16), end: H(20) }));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Jueves 3 de diciembre/);
    expect(await Reservation.countDocuments({ box: b1, date: '2026-11-26' })).toBe(0);
  });

  it('cinco reservas simultáneas del mismo turno: solo una gana', async () => {
    const agents = await Promise.all(
      ['laura', 'martin', 'sofia', 'laura', 'martin'].map((w) => loginAs(ctx.app, w)),
    );
    const results = await Promise.all(
      agents.map((a) => a.post('/api/bookings').send(body({ start: H(12), end: H(16) }))),
    );
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
    // Si la misma persona la pide dos veces, la segunda puede seguir con la que ya le quedó guardada.
    const won = results.filter((r) => r.status === 201).map((r) => r.body.reservations[0].id);
    expect(new Set(won).size).toBe(1);
    expect(await Reservation.countDocuments({ box: b2, date: '2026-11-26', start: H(12) })).toBe(1);
  });

  it('días sumados que se repiten: lunes, miércoles y jueves durante 4 semanas, en un solo pago', async () => {
    const days = ['2026-11-30', '2026-12-02', '2026-12-03']; // sin el 8/12 ni el 25/12, que son feriados
    const dates = days.flatMap((d) => [0, 7, 14, 21].map((n) => addDays(d, n))).sort();
    const res = await laura.post('/api/bookings').send(body({ dates, start: H(12), end: H(16) }));
    expect(res.status).toBe(201);
    expect(res.body.reservations).toHaveLength(12);
    expect(res.body.amountDue).toBe(12 * 40000);
    expect(new Set(res.body.reservations.map((r) => r.groupId)).size).toBe(1);
    expect(res.body.checkout.amount).toBe(12 * 40000);
  });

  it('hasta 28 turnos juntos (todos los días durante 4 semanas)', async () => {
    const dates = Array.from({ length: 29 }, (_, i) => addDays('2026-11-26', i));
    const res = await laura.post('/api/bookings').send(body({ dates }));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Podés reservar hasta 28 turnos juntos.');
  });

  it('no deja retener más de 28 turnos sin pagar', async () => {
    const dates = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'];
    expect((await laura.post('/api/bookings').send(body({ dates, start: H(12), end: H(16) }))).status).toBe(
      201,
    );
    // 5 retenidos + 24 = 29: no entra (todas dentro de las semanas que se pueden reservar).
    const more = Array.from({ length: 24 }, (_, i) => addDays('2026-11-26', i));
    const res = await laura.post('/api/bookings').send(body({ dates: more, start: H(16), end: H(20) }));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/reservas sin pagar/);
  });

  it('si deja vencer dos reservas sin pagar, tiene que esperar para volver a reservar', async () => {
    const after = (min) => new Date(FIXED_NOW.getTime() + min * 60 * 1000);
    const dates = ['2026-11-30', '2026-12-07', '2026-12-14']; // tres turnos juntos cuentan como una
    const book = () => laura.post('/api/bookings').send(body({ dates, start: H(12), end: H(16) }));
    expect((await book()).status).toBe(201);
    ctx.setNow(after(16));
    expect((await book()).status).toBe(201);
    ctx.setNow(after(32));
    const res = await book();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/2 reservas sin pagar .* a las 13:01/); // la primera fue a las 10:00
    // A las demás no les cambia nada, y a ella se le pasa a las 3 horas.
    const martin = await loginAs(ctx.app, 'martin');
    expect((await martin.post('/api/bookings').send(body())).status).toBe(201);
    ctx.setNow(after(181));
    expect((await book()).status).toBe(201);
  });

  it('soltar la reserva a último momento cuenta como dejarla sin pagar; soltarla enseguida, no', async () => {
    let min = 0;
    const holdAndDrop = async (minutes) => {
      const booked = await laura.post('/api/bookings').send(body());
      expect(booked.status).toBe(201);
      ctx.setNow(new Date(FIXED_NOW.getTime() + (min += minutes) * 60 * 1000));
      await laura.post(`/api/bookings/${booked.body.reservations[0].id}/cancel`);
    };
    for (let i = 0; i < 4; i++) await holdAndDrop(2);
    await holdAndDrop(14);
    await holdAndDrop(14);
    expect((await laura.post('/api/bookings').send(body())).status).toBe(409);
  });

  it('si no paga en 15 minutos el turno se libera solo', async () => {
    await laura.post('/api/bookings').send(body());
    ctx.setNow(new Date(FIXED_NOW.getTime() + 16 * 60 * 1000));
    const martin = await loginAs(ctx.app, 'martin');
    const ag = await martin.get('/api/agenda?from=2026-11-26&to=2026-11-26');
    expect(cell(ag.body, '2026-11-26', b2)[0].kind).toBe('libre');
    expect((await martin.post('/api/bookings').send(body())).status).toBe(201);
  });

  it('"Mis reservas" trae solo las propias, con saldo y si ya se cumplió', async () => {
    const res = await laura.get('/api/bookings/mine');
    expect(res.status).toBe(200);
    expect(res.body.reservations.every((r) => r.tenant === String(data.users.laura._id))).toBe(true);
    const lunes = res.body.reservations.find((r) => r.date === '2026-11-23');
    expect(lunes).toMatchObject({ status: 'confirmada', fulfilled: true, upcoming: false, balance: 0 });
    const pend = res.body.reservations.find((r) => r.date === '2026-12-01');
    expect(pend).toMatchObject({ status: 'confirmada', paid: 20000, balance: 20000, upcoming: true });
  });

  it('nadie ve reservas ajenas salvo la admin', async () => {
    const r = await Reservation.findOne({ tenant: data.users.laura._id });
    const martin = await loginAs(ctx.app, 'martin');
    expect((await martin.get(`/api/bookings/${r._id}`)).status).toBe(403);
    expect((await laura.get(`/api/bookings/${r._id}`)).status).toBe(200);
    const yanina = await loginAs(ctx.app, 'yanina');
    const adm = await yanina.get(`/api/bookings/${r._id}`);
    expect(adm.body.reservation.tenant.name).toBe('Laura Gómez');
  });

  it('la admin lista y filtra todas las reservas', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const cancelled = await yanina.get('/api/bookings?status=cancelada');
    expect(cancelled.body.reservations.map((r) => r.tenant.name)).toEqual(['Laura Gómez']);
    const box = await yanina.get(`/api/bookings?boxId=${b1}&from=2026-12-01`);
    expect(box.body.reservations.every((r) => r.box.name === 'Box 1' && r.date >= '2026-12-01')).toBe(true);
    expect((await laura.get('/api/bookings')).status).toBe(403);
  });
});

describe('cancelaciones', () => {
  let ctx;
  let data;
  const find = (tenant, date) => Reservation.findOne({ tenant: data.users[tenant]._id, date });

  beforeEach(async () => {
    ctx = makeApp();
    data = await seed();
  });

  it('con 7 días o más devuelve todo, avisa a los dos y libera el turno', async () => {
    const martin = await loginAs(ctx.app, 'martin');
    const r = await find('martin', '2026-12-03');

    const preview = await martin.get(`/api/bookings/${r._id}/refund-preview`);
    expect(preview.body).toMatchObject({ amount: 40000 });
    expect(preview.body.policy).toHaveLength(2);

    const res = await martin.post(`/api/bookings/${r._id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.refund.amount).toBe(40000);
    expect(res.body.reservation).toMatchObject({
      status: 'cancelada',
      cancel: { by: 'tenant', refund: 40000, refunded: false },
    });

    const mail = ctx.mailer.to('martin@demo.com')[0];
    expect(mail.subject).toBe('Reserva cancelada · Jue 3/12, 16 a 20 h');
    expect(mail.text).toContain('Box 1 · Jueves 3 de diciembre · 16:00 a 20:00');
    expect(mail.text).toContain('Te vamos a devolver $40.000.');
    expect(ctx.mailer.to('yanina@demo.com')[0].subject).toBe(
      'Cancelación: Martín Ruiz · Jue 3/12, 16 a 20 h',
    );

    const laura = await loginAs(ctx.app, 'laura');
    const ag = await laura.get('/api/agenda?from=2026-12-03&to=2026-12-03');
    expect(ag.body.days[0].boxes[String(data.boxes[0]._id)].at(-1).kind).toBe('libre');
  });

  it('con menos de 7 días la seña no se devuelve', async () => {
    const martin = await loginAs(ctx.app, 'martin');
    const r = await find('martin', '2026-11-28');
    const res = await martin.post(`/api/bookings/${r._id}/cancel`);
    expect(res.body.refund.amount).toBe(0);
    expect(res.body.reservation.cancel.refunded).toBe(true); // no queda nada por devolver
    expect(ctx.mailer.to('martin@demo.com')[0].text).toContain('No corresponde devolución.');
  });

  it('con menos de 7 días y pago total devuelve el 50 %', async () => {
    const sofia = await loginAs(ctx.app, 'sofia');
    const r = await find('sofia', '2026-11-25');
    const res = await sofia.post(`/api/bookings/${r._id}/cancel`);
    expect(res.body.refund.amount).toBe(20000);
  });

  it('si cancela la administración devuelve todo y no se autoavisa', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const r = await find('martin', '2026-11-28');
    const res = await yanina.post(`/api/bookings/${r._id}/cancel`);
    expect(res.body.refund.amount).toBe(20000);
    expect(res.body.reservation.cancel.by).toBe('admin');
    expect(ctx.mailer.to('martin@demo.com')[0].text).toContain('La administración canceló tu reserva');
    expect(ctx.mailer.to('yanina@demo.com')).toHaveLength(0);
  });

  it('no cancela reservas ajenas, ya canceladas ni turnos que ya empezaron', async () => {
    const martin = await loginAs(ctx.app, 'martin');
    const laura = await loginAs(ctx.app, 'laura');
    const ajena = await find('laura', '2026-12-02');
    expect((await martin.post(`/api/bookings/${ajena._id}/cancel`)).status).toBe(403);

    const pasada = await find('laura', '2026-11-23');
    expect((await laura.post(`/api/bookings/${pasada._id}/cancel`)).body.error.message).toBe(
      'El turno ya empezó: no se puede cancelar.',
    );

    const cancelada = await find('laura', '2026-12-05');
    expect((await laura.post(`/api/bookings/${cancelada._id}/cancel`)).status).toBe(400);
  });

  it('dos cancelaciones simultáneas: solo una se aplica y se manda un solo mail', async () => {
    const martin = await loginAs(ctx.app, 'martin');
    const r = await find('martin', '2026-12-03');
    const [a, b] = await Promise.all([
      martin.post(`/api/bookings/${r._id}/cancel`),
      martin.post(`/api/bookings/${r._id}/cancel`),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(ctx.mailer.to('martin@demo.com')).toHaveLength(1);
  });

  it('soltar una reserva sin pagar no manda mails', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const booked = await laura.post('/api/bookings').send({
      boxId: String(data.boxes[1]._id),
      dates: ['2026-11-26'],
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
    });
    const res = await laura.post(`/api/bookings/${booked.body.reservations[0].id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.refund.amount).toBe(0);
    expect(ctx.mailer.sent).toHaveLength(0);
  });

  it('la admin marca la devolución como hecha y se le avisa al inquilino', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const laura = await loginAs(ctx.app, 'laura');
    const r = await find('laura', '2026-12-05');
    expect((await laura.post(`/api/bookings/${r._id}/refunded`)).status).toBe(403);

    const res = await yanina.post(`/api/bookings/${r._id}/refunded`);
    expect(res.status).toBe(200);
    expect(res.body.reservation.cancel.refunded).toBe(true);
    expect(ctx.mailer.to('laura@demo.com')[0].subject).toBe('Te devolvimos $20.000');
    expect((await yanina.post(`/api/bookings/${r._id}/refunded`)).status).toBe(409);

    const activa = await find('laura', '2026-12-02');
    expect((await yanina.post(`/api/bookings/${activa._id}/refunded`)).status).toBe(400);
  });
});

describe('ficha del inquilino', () => {
  it('suma lo abonado, las horas, las cancelaciones y lo que viene', async () => {
    const ctx = makeApp();
    const data = await seed();
    const yanina = await loginAs(ctx.app, 'yanina');
    const res = await yanina.get(`/api/users/${data.users.laura._id}/summary`);
    expect(res.status).toBe(200);
    // confirmadas: 40.000 + 40.000 + seña de 20.000; cancelada: 40.000 - 20.000 devueltos
    expect(res.body.paid).toBe(120000);
    expect(res.body.hours).toBe(4); // las del turno que ya pasó: los otros dos todavía no los usó
    expect(res.body.cancelled).toBe(1);
    expect(res.body.upcoming.map((r) => r.date)).toEqual(['2026-12-01', '2026-12-02']);
    const laura = await loginAs(ctx.app, 'laura');
    expect((await laura.get(`/api/users/${data.users.laura._id}/summary`)).status).toBe(403);
  });
});
