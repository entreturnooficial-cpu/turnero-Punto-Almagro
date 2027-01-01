import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Block, Reservation, WaitlistEntry, Window } from '../src/DAO/mongo/models/index.js';

/*
 * Cómo se ponen y se quitan los bloqueos de la administradora ("Lo uso yo"), sobre una agenda vacía. Hoy es el miércoles
 * 25/11/2026 a las 10; los martes que siguen son el 1, el 8, el 15, el 22 y el 29/12.
 */
const H = (h) => h * 60;
const [TUE_1, TUE_8, TUE_15, TUE_22] = ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'];
const SUNDAY = '2026-12-13';
const FREED = '¡Se liberó un horario que esperabas!';

describe('bloqueos de la administradora', () => {
  let t;
  beforeEach(async () => {
    const ctx = makeApp();
    const data = await seed();
    await Promise.all([Reservation, Block, Window, WaitlistEntry].map((m) => m.deleteMany({})));
    const [b1, b2] = data.boxes.map((b) => String(b._id));
    t = { ctx, data, b1, b2 };
    for (const who of ['yanina', 'laura', 'martin']) t[who] = await loginAs(ctx.app, who);
    // El 8/12 es feriado: acá se atiende, para que todos los martes sean iguales.
    await t.yanina.patch('/api/settings').send({ openHolidays: [TUE_8] });
    ctx.mailer.sent.length = 0;
  });

  /** Lo que hay en la agenda de un día, como lo ve cada una: "bloqueo 8-12", "libre 12-16"… */
  const day = async (date, box = t.b1, who = t.yanina) => {
    const res = await who.get(`/api/agenda?from=${date}&to=${date}`);
    return res.body.days[0].boxes[box].map((i) => `${i.kind} ${i.start / 60}-${i.end / 60}`);
  };
  const block = (date, start, end, more = {}) =>
    t.yanina.post('/api/agenda/blocks').send({ boxIds: [t.b1], date, start: H(start), end: H(end), ...more });
  const weekly = (date, start, end, more) => block(date, start, end, { weekly: true, ...more });
  const publish = (date, start, end) =>
    t.yanina.post('/api/agenda/windows').send({ boxId: t.b1, date, start: H(start), end: H(end) });
  const lift = (id, query = '') => t.yanina.delete(`/api/agenda/blocks/${id}${query}`);
  const book = (date, start = 8, end = start + 4) =>
    t.yanina.post('/api/bookings/admin').send({
      tenantId: String(t.data.users.laura._id),
      boxId: t.b1,
      date,
      start: H(start),
      end: H(end),
      charge: 'total',
      method: 'efectivo',
    });
  const wait = (who, date, start = 8, end = start + 4) =>
    who.post('/api/waitlist/toggle').send({ boxId: t.b1, date, start: H(start), end: H(end) });
  /** Los avisos de lista de espera que le llegaron, con el día de cada uno. */
  const noticesTo = (who) =>
    t.ctx.mailer
      .to(`${who}@demo.com`)
      .filter((m) => m.subject.startsWith(FREED))
      .map((m) => m.text.match(/(\d+ de \w+)/)[1]);

  describe('todas las semanas, con bloqueos sueltos más adelante', () => {
    it('se queda con los que le quedan adentro: no hay dos encimados, y liberar el día lo libera', async () => {
      await block(TUE_15, 8, 12, { note: 'Viene el técnico' });
      await block(TUE_22, 9, 10);
      const res = await weekly(TUE_1, 8, 12, { note: 'Pacientes propios' });
      expect(res.status).toBe(201);
      const free = ['bloqueo 8-12', 'libre 12-16', 'libre 16-20'];
      for (const date of [TUE_1, TUE_8, TUE_15, TUE_22]) expect(await day(date)).toEqual(free);
      expect(await Block.countDocuments()).toBe(1);

      expect((await lift(res.body.block.id, `?scope=day&date=${TUE_15}`)).status).toBe(200);
      expect(await day(TUE_15, t.b1, t.laura)).toEqual(['libre 8-12', 'libre 12-16', 'libre 16-20']);
    });

    it('también con el de ese mismo día: bloquearlo y después repetirlo no da error', async () => {
      await block(TUE_1, 8, 12);
      expect((await weekly(TUE_1, 8, 12)).status).toBe(201);
      expect(await day(TUE_1)).toEqual(['bloqueo 8-12', 'libre 12-16', 'libre 16-20']);
    });

    it('al deshacerlo vuelven los sueltos, con su nota y lo que tapaban', async () => {
      await t.yanina.patch('/api/settings').send({ openDays: [1, 2, 3, 4, 5] });
      const saturday = '2026-12-12';
      await publish(saturday, 10, 12);
      await block(saturday, 10, 12, { note: 'Supervisión' });
      const res = await weekly('2026-11-28', 8, 14);
      expect(await day(saturday)).toEqual(['bloqueo 8-14']);

      await lift(res.body.block.id, '?undo=true');
      expect(await day('2026-12-05')).toEqual([]);
      expect(await day(saturday)).toEqual(['bloqueo 10-12']);
      const [loose] = await Block.find();
      expect(loose).toMatchObject({ date: saturday, note: 'Supervisión', recurring: false });
      await lift(loose._id);
      expect(await day(saturday, t.b1, t.laura)).toEqual(['libre 10-12']);
    });

    it('si alguno se cruza a medias dice qué día es, y no bloquea nada', async () => {
      await block(TUE_15, 10, 14);
      const res = await weekly(TUE_1, 8, 12, { boxIds: [t.b2, t.b1] });
      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe(
        'El Mar 15/12 ya tenés un bloqueo en Box 1 de 10:00 a 14:00 que se cruza con este horario. Liberalo primero.',
      );
      expect(await Block.countDocuments()).toBe(1);
      expect(await day(TUE_1, t.b2)).toEqual(['libre 8-12', 'libre 12-16', 'libre 16-20']);
    });

    it('no toca los de otro día, otro horario u otro consultorio', async () => {
      await block('2026-12-16', 8, 12); // miércoles
      await block(TUE_15, 16, 20);
      await block(TUE_15, 8, 12, { boxIds: [t.b2] });
      await block('2026-11-26', 8, 12);
      await weekly(TUE_1, 8, 12);
      expect(await Block.countDocuments({ recurring: false })).toBe(4);
    });
  });

  describe('todas las semanas, desde hoy', () => {
    beforeEach(async () => {
      await book('2026-11-25', 12);
      t.ctx.setNow(new Date('2026-11-25T21:00:00Z')); // hoy, 18 h: el turno de 12 a 16 ya terminó
    });

    it('no lo frena un turno que ya terminó, y hoy se sigue viendo ese turno', async () => {
      expect((await weekly('2026-11-25', 12, 16)).status).toBe(201);
      expect(await day('2026-11-25')).toEqual(['libre 8-12', 'reserva 12-16', 'libre 16-20']);
      expect(await day('2026-12-02')).toEqual(['libre 8-12', 'bloqueo 12-16', 'libre 16-20']);
    });

    it('si el horario todavía no terminó, lo que queda de hoy también se bloquea', async () => {
      expect((await weekly('2026-11-25', 12, 20)).status).toBe(201);
      expect(await day('2026-11-25')).toEqual(['libre 8-12', 'reserva 12-16', 'bloqueo 12-20']);
    });

    it('un turno en curso o por venir sí lo frena', async () => {
      t.ctx.setNow(new Date('2026-11-25T18:00:00Z')); // 15 h
      expect((await weekly('2026-11-25', 12, 16)).body.error.message).toMatch(
        /^El Mié 25\/11 .* Laura Gómez/,
      );
      t.ctx.setNow(new Date('2026-11-25T21:00:00Z'));
      await book('2026-12-09', 12);
      expect((await weekly('2026-11-25', 12, 16)).body.error.message).toMatch(/^El Mié 9\/12 .* Laura Gómez/);
    });
  });

  describe('al quitar un bloqueo de todas las semanas', () => {
    it('avisa a quienes esperaban en cada fecha que se libera, una sola vez', async () => {
      const { body } = await weekly('2026-11-24', 8, 12); // desde ayer
      await lift(body.block.id, `?scope=day&date=${TUE_22}`);
      await block(TUE_22, 8, 12); // ese día sigue bloqueado por otro lado
      await wait(t.laura, TUE_1);
      await wait(t.laura, TUE_15);
      await wait(t.martin, TUE_15);
      await wait(t.martin, TUE_22);
      await WaitlistEntry.create({
        user: t.data.users.martin._id,
        box: t.b1,
        date: '2026-11-24',
        start: H(8),
        end: H(12),
      });

      expect((await lift(body.block.id, '?scope=all')).status).toBe(200);
      expect(noticesTo('laura')).toEqual(['1 de diciembre', '15 de diciembre']);
      expect(noticesTo('martin')).toEqual(['15 de diciembre']);
      const left = await WaitlistEntry.find().sort({ date: 1 });
      expect(left.map((e) => e.date)).toEqual(['2026-11-24', TUE_22]);
    });

    it('se puede volver a poner tal cual, con los días que ya había liberado', async () => {
      await weekly(TUE_1, 8, 12, { note: 'Pacientes propios' });
      const { _id } = await Block.findOne();
      await lift(_id, `?scope=day&date=${TUE_8}`);
      await book(TUE_8);
      const { body } = await lift(_id, '?scope=all');
      expect(await day(TUE_15)).toContain('libre 8-12');

      const { fromDate, start, end, note, exceptions } = body.block;
      const again = await t.yanina
        .post('/api/agenda/blocks')
        .send({ boxId: t.b1, date: fromDate, start, end, note, weekly: true, exceptions });
      expect(again.status).toBe(201);
      expect(await day(TUE_1)).toContain('bloqueo 8-12');
      expect(await day(TUE_8)).toEqual(['reserva 8-12', 'libre 12-16', 'libre 16-20']);
      expect(await day(TUE_15)).toContain('bloqueo 8-12');
      expect(again.body.block.note).toBe('Pacientes propios');
    });

    it('si en el medio alguien reservó, no lo pisa y dice de quién es', async () => {
      const { body } = await weekly(TUE_1, 8, 12);
      await lift(body.block.id, '?scope=all');
      await book(TUE_15);
      const again = await weekly(TUE_1, 8, 12, { exceptions: [] });
      expect(again.status).toBe(409);
      expect(again.body.error.message).toMatch(/Mar 15\/12 .* Laura Gómez/);
    });
  });

  describe('liberar un solo día de un bloqueo de todas las semanas', () => {
    const again = (id, date) => t.yanina.post(`/api/agenda/blocks/${id}/days`).send({ date });

    it('se puede deshacer: ese día vuelve a quedar bloqueado con los demás', async () => {
      const { block: b } = (await weekly(TUE_1, 8, 12)).body;
      await lift(b.id, `?scope=day&date=${TUE_8}`);
      expect(await day(TUE_8)).toContain('libre 8-12');
      expect((await again(b.id, TUE_8)).status).toBe(200);
      expect(await day(TUE_8)).toContain('bloqueo 8-12');
      await lift(b.id, '?scope=all');
      expect(await day(TUE_8)).toContain('libre 8-12');
      expect((await again(b.id, TUE_8)).status).toBe(404);
    });

    it('si en el medio alguien lo reservó o ella lo ocupó, no lo pisa', async () => {
      const { block: b } = (await weekly(TUE_1, 8, 12)).body;
      await lift(b.id, `?scope=day&date=${TUE_8}`);
      await lift(b.id, `?scope=day&date=${TUE_15}`);
      await book(TUE_8);
      await block(TUE_15, 9, 10);
      expect((await again(b.id, TUE_8)).body.error.message).toMatch(/^El Mar 8\/12 .* Laura Gómez/);
      expect((await again(b.id, TUE_15)).body.error.message).toBe('Ya tenés ese horario bloqueado.');
      expect((await again(b.id, TUE_22)).status).toBe(409); // no lo había liberado
      expect(await day(TUE_8)).toContain('reserva 8-12');
    });

    it('solo la administradora', async () => {
      const { block: b } = (await weekly(TUE_1, 8, 12)).body;
      expect((await t.laura.post(`/api/agenda/blocks/${b.id}/days`).send({ date: TUE_8 })).status).toBe(403);
      expect((await again(b.id, 'mañana')).status).toBe(400);
    });
  });

  describe('un bloqueo que tapaba un rato publicado', () => {
    it('al liberarlo se vuelve a publicar, y avisa si lo que liberó se puede reservar', async () => {
      await publish(SUNDAY, 10, 12);
      const { block: b } = (await block(SUNDAY, 10, 12)).body;
      expect(await day(SUNDAY, t.b1, t.laura)).toEqual(['ocupado 10-12']);
      await wait(t.laura, SUNDAY, 10, 12);

      const { body } = await lift(b.id);
      expect(body).toMatchObject({ free: true, restoredWindows: [{ start: H(10), end: H(12) }] });
      expect(await day(SUNDAY, t.b1, t.laura)).toEqual(['libre 10-12']);
      expect(noticesTo('laura')).toEqual(['13 de diciembre']);
    });

    it('sin nada publicado en un día cerrado, o si ya pasó, no dice que se pueda reservar', async () => {
      const closed = (await block(SUNDAY, 10, 12)).body.block;
      expect((await lift(closed.id)).body.free).toBe(false);
      const started = (await block('2026-11-25', 8, 12)).body.block;
      expect((await lift(started.id)).body.free).toBe(false);
      // Con la otra mitad del turno bloqueada, lo que queda no es un turno.
      const half = (await block(TUE_1, 8, 10)).body.block;
      await block(TUE_1, 10, 12);
      expect((await lift(half.id)).body.free).toBe(false);
      const whole = (await block(TUE_15, 8, 12)).body.block;
      expect((await lift(whole.id)).body.free).toBe(true);
    });

    it('si después publicó otra cosa encima, no lo repite', async () => {
      await publish(SUNDAY, 10, 14);
      const { block: b } = (await block(SUNDAY, 10, 12)).body;
      await publish(SUNDAY, 12, 14);
      await lift(b.id);
      expect(await Window.countDocuments()).toBe(1);
      expect(await day(SUNDAY)).toEqual(['libre 12-14']);
    });

    it('tampoco se pierde si el que lo tapaba quedó adentro de uno de todas las semanas', async () => {
      const [next, after] = ['2026-12-20', '2026-12-27'];
      for (const date of [next, after]) {
        await publish(date, 10, 12);
        await block(date, 10, 12);
      }
      const { block: b } = (await weekly(SUNDAY, 8, 14)).body;
      expect(await day(next)).toEqual(['bloqueo 8-14']);
      await lift(b.id, `?scope=day&date=${next}`);
      expect(await day(next, t.b1, t.laura)).toEqual(['libre 10-12']);
      await lift(b.id, '?scope=all');
      expect(await day(after, t.b1, t.laura)).toEqual(['libre 10-12']);
      expect(await Window.countDocuments()).toBe(2);
    });

    it('el de todas las semanas lo devuelve al liberar ese día, y una sola vez', async () => {
      await publish(SUNDAY, 10, 12);
      const { block: b } = (await weekly(SUNDAY, 8, 14)).body;
      expect(await Window.countDocuments()).toBe(0);
      await lift(b.id, `?scope=day&date=${SUNDAY}`);
      expect(await day(SUNDAY)).toEqual(['libre 10-12']);
      const [win] = await Window.find();
      await t.yanina.delete(`/api/agenda/windows/${win._id}`);
      await lift(b.id, '?scope=all');
      expect(await day(SUNDAY)).toEqual([]); // ella ya lo había quitado
    });
  });
});
