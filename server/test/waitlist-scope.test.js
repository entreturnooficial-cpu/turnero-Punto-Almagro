import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs, makeApp, seed } from './helpers.js';
import {
  Block,
  Notification,
  Reservation,
  User,
  WaitlistEntry,
  Window,
} from '../src/DAO/mongo/models/index.js';

/*
 * «Avisame si se libera» de un horario, de todos los de ese día o de toda la semana, sobre una agenda vacía. Hoy es el
 * miércoles 25/11/2026 a las 10. La semana de las pruebas va del lunes 30/11 al domingo 6/12.
 */
const H = (h) => h * 60;
const [MON, TUE, THU, SAT, SUN] = ['2026-11-30', '2026-12-01', '2026-12-03', '2026-12-05', '2026-12-06'];
const NEXT_MON = '2026-12-07';

let ctx, data, b1, b2, yanina, laura, martin;
beforeEach(async () => {
  ctx = makeApp();
  data = await seed();
  await Promise.all([Reservation, Block, Window, WaitlistEntry, Notification].map((m) => m.deleteMany({})));
  [b1, b2] = data.boxes.map((b) => String(b._id));
  [yanina, laura, martin] = await Promise.all(['yanina', 'laura', 'martin'].map((w) => loginAs(ctx.app, w)));
  ctx.mailer.sent.length = 0;
});

/** Alguien tiene ese turno (lo carga Yanina). */
const taken = (date, start = 8, { who = 'martin', box = b1 } = {}) =>
  yanina.post('/api/bookings/admin').send({
    tenantId: String(data.users[who]._id),
    boxId: box,
    date,
    start: H(start),
    end: H(start + 4),
    charge: 'total',
    method: 'efectivo',
  });
const block = async (date, start, end, more = {}) => {
  const body = { boxId: b1, date, start: H(start), end: H(end), ...more };
  return (await yanina.post('/api/agenda/blocks').send(body)).body.block.id;
};
const lift = (id, query = '') => yanina.delete(`/api/agenda/blocks/${id}${query}`);
const ask = (who, date, start, more = {}) =>
  who
    .post('/api/waitlist/toggle')
    .send({ boxId: b1, date, start: H(start), end: H(start + 4), on: true, ...more });
/** Lo que espera alguien: "2026-12-01 8-12". */
const waits = async (who, box = b1) =>
  (await who.get('/api/waitlist/mine')).body.entries
    .filter((e) => e.box === box)
    .map((e) => `${e.date} ${e.start / 60}-${e.end / 60}`);
const noticesTo = (who) =>
  ctx.mailer.to(`${who}@demo.com`).filter((m) => /^¡Se liber(ó|aron) /.test(m.subject));

describe('anotarse en todos los de un día o una semana', () => {
  it('el día: una espera por cada horario que ve ocupado ese día en ese consultorio', async () => {
    await taken(TUE, 8);
    await block(TUE, 12, 16); // para ella también figura «Ocupado»
    await taken(TUE, 8, { box: b2 });
    await taken(THU, 8);
    const res = await ask(laura, TUE, 8, { scope: 'dia' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ waiting: true, count: 2 });
    expect(await waits(laura)).toEqual([`${TUE} 8-12`, `${TUE} 12-16`]);
    expect(await waits(laura, b2)).toEqual([]);

    const agenda = await laura.get(`/api/agenda?from=${TUE}&to=${TUE}`);
    expect(agenda.body.days[0].boxes[b1].map((i) => Boolean(i.waiting))).toEqual([true, true, false]);
  });

  it('la semana, de lunes a domingo: no los suyos, ni los libres, ni los de la que sigue', async () => {
    await yanina.post('/api/agenda/windows').send({ boxId: b1, date: SUN, start: H(10), end: H(12) });
    for (const day of [MON, THU, SAT, NEXT_MON]) await taken(day, 8);
    await taken(THU, 12, { who: 'laura' });
    await yanina.post('/api/bookings/admin').send({
      tenantId: String(data.users.martin._id),
      boxId: b1,
      date: SUN,
      start: H(10),
      end: H(12),
      charge: 'total',
      method: 'efectivo',
    });
    const res = await ask(laura, THU, 8, { scope: 'semana' });
    expect(res.body).toEqual({ waiting: true, count: 4 });
    expect(await waits(laura)).toEqual([`${MON} 8-12`, `${THU} 8-12`, `${SAT} 8-12`, `${SUN} 10-12`]);
  });

  it('de esta semana, solo lo que todavía no empezó', async () => {
    for (const [day, start] of [
      ['2026-11-24', 8],
      ['2026-11-25', 8],
      ['2026-11-25', 12],
      ['2026-11-27', 8],
    ])
      await Reservation.create({
        tenant: data.users.martin._id,
        box: b1,
        date: day,
        start: H(start),
        end: H(start + 4),
        payType: 'total',
        method: 'mp',
        total: 1,
        paid: 1,
        status: 'confirmada',
      });
    expect((await ask(laura, '2026-11-27', 8, { scope: 'semana' })).body.count).toBe(2);
    expect(await waits(laura)).toEqual(['2026-11-25 12-16', '2026-11-27 8-12']);
  });

  it('un turno de otra en un día que se cerró no cuenta: aunque lo cancele, no se va a poder reservar', async () => {
    await taken(TUE, 8);
    await taken(THU, 8);
    await yanina.patch('/api/settings').send({ closedDates: [THU] });
    expect((await ask(laura, TUE, 8, { scope: 'semana' })).body.count).toBe(1);
    expect(await waits(laura)).toEqual([`${TUE} 8-12`]);
  });

  it('los que ya esperaba no fallan ni se repiten, tampoco con doble clic', async () => {
    await taken(TUE, 8);
    await taken(TUE, 12);
    await ask(laura, TUE, 12);
    const both = await Promise.all([1, 2].map(() => ask(laura, TUE, 8, { scope: 'dia' })));
    for (const res of both) expect(res.body).toEqual({ waiting: true, count: 2 });
    expect(await WaitlistEntry.countDocuments()).toBe(2);
  });

  it('si el que tocó se liberó mientras miraba, se lo dice en vez de dejarla esperando otro', async () => {
    await taken(TUE, 12);
    const res = await ask(laura, TUE, 8, { scope: 'dia' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Ese horario ya se liberó: cerrá esta ventana y reservalo.');
    expect(await WaitlistEntry.countDocuments()).toBe(0);
  });

  it('si ya no queda ninguno ocupado, la manda a mirar la agenda', async () => {
    await taken(TUE, 8);
    await yanina.patch('/api/settings').send({ closedDates: [TUE] });
    const res = await ask(laura, TUE, 8, { scope: 'dia' });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/mirá la agenda/);
    expect(await WaitlistEntry.countDocuments()).toBe(0);
  });

  it('para salir: ese, los de ese día o los de esa semana, y solo los suyos de ese consultorio', async () => {
    for (const day of [MON, TUE, NEXT_MON]) await taken(day, 8);
    await taken(TUE, 12);
    await taken(TUE, 8, { box: b2 });
    const sofia = await loginAs(ctx.app, 'sofia');
    for (const who of [laura, sofia]) await ask(who, MON, 8, { scope: 'semana' });
    await ask(laura, NEXT_MON, 8);
    await ask(laura, TUE, 8, { boxId: b2 });

    const off = (scope, start = 8) => ask(laura, TUE, start, { on: false, ...(scope && { scope }) });
    expect((await off('turno', 12)).body).toEqual({ waiting: false, count: 1 });
    expect(await waits(laura)).toEqual([`${MON} 8-12`, `${TUE} 8-12`, `${NEXT_MON} 8-12`]);
    expect((await off('dia')).body).toEqual({ waiting: false, count: 1 });
    expect(await waits(laura)).toEqual([`${MON} 8-12`, `${NEXT_MON} 8-12`]);
    expect((await off('semana')).body).toEqual({ waiting: false, count: 1 });
    expect(await waits(laura)).toEqual([`${NEXT_MON} 8-12`]);
    expect(await waits(laura, b2)).toEqual([`${TUE} 8-12`]);
    expect((await off('semana')).body).toEqual({ waiting: false, count: 0 }); // en otra pestaña ya había salido
    expect(await waits(sofia)).toEqual([`${MON} 8-12`, `${TUE} 8-12`, `${TUE} 12-16`]); // lo de otra no se toca
  });

  it('la página de antes no dice cuántos: es ese horario', async () => {
    await taken(TUE, 8);
    await taken(TUE, 12);
    expect((await ask(laura, TUE, 8)).body).toEqual({ waiting: true, count: 1 });
    expect((await ask(laura, TUE, 8, { on: undefined })).body).toEqual({ waiting: false, count: 1 });
    expect((await ask(laura, TUE, 8, { scope: 'mes' })).status).toBe(400);
    expect((await ask(yanina, TUE, 8, { scope: 'dia' })).status).toBe(403);
  });
});

describe('lo que se libera junto se avisa en un solo mail', () => {
  it('un día entero que ella usaba: a cada persona, los horarios que esperaba', async () => {
    const id = await block(TUE, 8, 20);
    const ofDay = { end: H(20), scope: 'dia' };
    await ask(laura, TUE, 8, ofDay);
    await ask(martin, TUE, 8, ofDay);
    await lift(id);
    for (const who of ['laura', 'martin']) {
      const [mail, ...rest] = noticesTo(who);
      expect(rest).toEqual([]);
      expect(mail.subject).toBe('¡Se liberaron 3 horarios que esperabas! · desde el mar 1/12, 8 a 12 h');
      expect(mail.text.match(/^• .*$/gm)).toEqual([
        '• Box 1 · Martes 1 de diciembre · 08:00 a 12:00',
        '• Box 1 · Martes 1 de diciembre · 12:00 a 16:00',
        '• Box 1 · Martes 1 de diciembre · 16:00 a 20:00',
      ]);
    }
    const { notifications } = (await laura.get('/api/notifications')).body;
    expect(notifications).toHaveLength(1);
    expect(notifications[0].link).toEqual({
      label: 'Ver los horarios',
      path: `/agenda/${b1}?dia=${TUE}`,
    });
    expect(await WaitlistEntry.countDocuments()).toBe(0);
  });

  it('los lista en orden y dice desde el primero, aunque los haya pedido al revés', async () => {
    const id = await block(TUE, 8, 20);
    await ask(laura, TUE, 16);
    await ask(laura, TUE, 8);
    await lift(id);
    const [mail] = noticesTo('laura');
    expect(mail.subject).toBe('¡Se liberaron 2 horarios que esperabas! · desde el mar 1/12, 8 a 12 h');
    expect(mail.text.match(/\d\d:00 a \d\d:00/g)).toEqual(['08:00 a 12:00', '16:00 a 20:00']);
  });

  it('un bloqueo de todas las semanas: todas las fechas juntas', async () => {
    const weekly = await block(TUE, 8, 12, { weekly: true });
    for (const day of [TUE, '2026-12-15', '2026-12-22']) await ask(laura, day, 8);
    await lift(weekly, '?scope=all');
    const [mail, ...rest] = noticesTo('laura');
    expect(rest).toEqual([]);
    expect(mail.text.match(/Martes \d+/g)).toEqual(['Martes 1', 'Martes 15', 'Martes 22']);
  });

  it('con uno solo, el aviso de siempre, que abre ese turno', async () => {
    const id = await block(TUE, 8, 12);
    await taken(TUE, 12);
    await ask(laura, TUE, 8, { scope: 'dia' });
    await lift(id);
    expect(noticesTo('laura').map((m) => m.subject)).toEqual([
      '¡Se liberó un horario que esperabas! · Mar 1/12, 8 a 12 h',
    ]);
    expect((await laura.get('/api/notifications')).body.notifications[0].link).toEqual({
      label: 'Reservarlo',
      path: `/agenda/${b1}?dia=${TUE}&turno=480-720`,
    });
    expect(await waits(laura)).toEqual([`${TUE} 12-16`]); // el otro lo sigue esperando
  });

  it('la pasada de la mañana: los de todos los consultorios juntos, y no se repite', async () => {
    await yanina.patch('/api/settings').send({ bookingWeeksAhead: 1 }); // hasta el domingo 6/12
    const [one, two] = [await block(NEXT_MON, 8, 12), await block('2026-12-09', 8, 12, { boxId: b2 })];
    await ask(laura, NEXT_MON, 8);
    await ask(laura, '2026-12-09', 8, { boxId: b2 });
    await lift(one);
    await lift(two);
    const daily = () => ctx.services.jobsService.notifyOpened();
    await daily();
    expect(noticesTo('laura')).toEqual([]);
    ctx.setNow(new Date('2026-11-30T12:00:00Z')); // el lunes siguiente ya se pueden reservar
    await daily();
    await daily();
    const [mail, ...rest] = noticesTo('laura');
    expect(rest).toEqual([]);
    expect(mail.subject).toBe('¡Se liberaron 2 horarios que esperabas! · desde el lun 7/12, 8 a 12 h');
    expect(mail.look.button.path).toBe(`/agenda?dia=${NEXT_MON}&vista=semana`); // de dos consultorios: que elija
  });

  it('una reserva de varios días que no se pagó, o que se cae porque suspendieron la cuenta: también', async () => {
    const dates = [MON, TUE, THU];
    const hold = () =>
      martin.post('/api/bookings').send({
        boxId: b1,
        dates,
        start: H(8),
        end: H(12),
        payType: 'total',
        method: 'mp',
        acceptTerms: true,
        termsVersion: 1,
      });
    expect((await hold()).status).toBe(201);
    await ask(laura, MON, 8, { scope: 'semana' });
    ctx.setNow(new Date('2026-11-25T13:16:00Z'));
    expect(await ctx.services.jobsService.expireHolds()).toBe(3);
    expect(noticesTo('laura')).toHaveLength(1);
    expect(noticesTo('laura')[0].text.match(/^• /gm)).toHaveLength(3);

    expect((await hold()).status).toBe(201);
    await ask(laura, MON, 8, { scope: 'semana' });
    await yanina.patch(`/api/users/${data.users.martin._id}/status`).send({ status: 'suspendido' });
    expect(noticesTo('laura')).toHaveLength(2);
    expect(noticesTo('laura')[1].text.match(/^• /gm)).toHaveLength(3);
  });

  it('si dos liberaciones corren juntas, cada horario se avisa una sola vez', async () => {
    await block(TUE, 8, 12);
    await block(TUE, 12, 16);
    await ask(laura, TUE, 8, { scope: 'dia' });
    await Block.deleteMany({});
    const { onSlotFreed } = ctx.services.waitlistService;
    await Promise.all([1, 2].map(() => onSlotFreed(b1, TUE))); // las dos ven libres los dos horarios
    const told = noticesTo('laura').flatMap((m) => m.text.match(/\d\d:00 a \d\d:00/g));
    expect(told.sort()).toEqual(['08:00 a 12:00', '12:00 a 16:00']);
  });

  it('el consultorio que tuvo un problema no se le ofrece a quien lo esperaba; si la cambió porque lo pidió, sí', async () => {
    const booked = async (date) => (await taken(date, 8)).body.reservation.id;
    const move = (id, boxId, date, requested) =>
      yanina.post(`/api/bookings/${id}/reschedule`).send({ boxId, date, start: H(8), end: H(12), requested });
    const broken = await booked(TUE);
    const asked = await booked(THU);
    await ask(laura, TUE, 8, { scope: 'semana' });

    expect((await move(broken, b2, TUE, false)).status).toBe(200);
    expect(noticesTo('laura')).toHaveLength(0);
    expect((await move(asked, b2, THU, true)).status).toBe(200);
    expect(noticesTo('laura').map((m) => m.text)).toEqual([expect.stringContaining('Jueves 3 de diciembre')]);

    // Y si después la pasa a otro día, el segundo consultorio sí queda libre de verdad.
    await ask(laura, TUE, 8, { boxId: b2 });
    expect((await move(broken, b2, SAT, false)).status).toBe(200);
    expect(noticesTo('laura')).toHaveLength(2);
  });

  it('a una cuenta suspendida no, y si falla el aviso de una persona a las demás les llega igual', async () => {
    const id = await block(TUE, 8, 20);
    for (const who of [laura, martin]) await ask(who, TUE, 8, { end: H(20), scope: 'dia' });
    const sofia = await loginAs(ctx.app, 'sofia');
    await ask(sofia, TUE, 8, { end: H(20), scope: 'dia' });
    await User.updateOne({ _id: data.users.martin._id }, { status: 'suspendido' });
    const { notifier } = ctx.services;
    const send = notifier.notify;
    vi.spyOn(notifier, 'notify').mockImplementation((user, ...mail) => {
      if (user.email === 'laura@demo.com') throw new Error('sin base de datos');
      return send(user, ...mail);
    });
    expect((await lift(id)).status).toBe(200); // liberar anduvo igual
    expect(noticesTo('laura')).toHaveLength(0);
    expect(noticesTo('martin')).toHaveLength(0);
    expect(noticesTo('sofia')).toHaveLength(1);
  });
});
