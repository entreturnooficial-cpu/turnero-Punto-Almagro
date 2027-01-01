import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs } from './helpers.js';
import { closedReason } from '../src/utils/holidays.util.js';
import { noticeOn } from '../src/utils/closures.util.js';

const H = (h) => h * 60;
const HOLIDAYS = { from: '2026-12-09', to: '2026-12-19', message: 'Cerramos por vacaciones' };

/** La administradora (yani), una profesional (laura) y cómo cerrar, cambiar y abrir días. */
async function prepare() {
  const ctx = makeApp();
  const { boxes, users } = await seed();
  const box = String(boxes[1]._id);
  const laura = await loginAs(ctx.app, 'laura');
  const yani = await loginAs(ctx.app, 'yanina');
  const close = (body) => yani.post('/api/settings/closures').send(body);
  const closures = async () => (await yani.get('/api/settings')).body.settings.closures;
  const day = async (date, who = laura) => {
    const { body } = await who.get('/api/agenda').query({ from: date, to: date });
    const [d] = body.days;
    return { ...d, free: d.boxes[box].filter((i) => i.kind === 'libre').length };
  };
  const book = (date) =>
    yani.post('/api/bookings/admin').send({
      tenantId: String(users.laura._id),
      boxId: box,
      date,
      start: H(8),
      end: H(12),
      charge: 'total',
      method: 'efectivo',
    });
  return { ...ctx, box, laura, yani, close, closures, day, book };
}

describe('cerrar varios días juntos', () => {
  it('no se puede reservar, dice por qué, y lo que ya estaba reservado sigue en pie', async () => {
    const t = await prepare();
    const booked = async () => (await t.yani.get('/api/settings/holidays')).body.booked;
    expect((await t.book('2026-12-10')).status).toBe(201);
    const before = await booked();
    expect(before['2026-12-10']).toBeGreaterThan(0);
    const res = await t.close({ ...HOLIDAYS, message: '  Cerramos   por\nvacaciones ' });
    expect(res.status).toBe(201);
    expect(res.body.settings.closures).toEqual([{ id: expect.stringMatching(/^[a-f\d]{24}$/), ...HOLIDAYS }]);

    for (const date of ['2026-12-09', '2026-12-14', '2026-12-19'])
      expect(await t.day(date)).toMatchObject({ open: false, closedReason: HOLIDAYS.message, free: 0 });
    for (const date of ['2026-12-07', '2026-12-21']) expect((await t.day(date)).free).toBe(3);
    expect((await t.book('2026-12-14')).status).toBe(409);
    expect((await t.day('2026-12-10')).boxes[t.box]).toEqual([
      expect.objectContaining({ kind: 'reserva', mine: true }),
    ]);
    // A otra profesional no le figura «ocupado»: aunque Laura lo cancele, ese día no se va a poder reservar.
    const martin = await loginAs(t.app, 'martin');
    expect((await t.day('2026-12-10', martin)).boxes[t.box]).toEqual([]);
    expect((await t.day('2026-12-10', t.yani)).boxes[t.box]).toEqual([
      expect.objectContaining({ kind: 'reserva' }),
    ]);
    expect(await booked()).toEqual(before);
  });

  it('también cierra un feriado que había abierto, y sin cartel dice «Cerrado»', async () => {
    const t = await prepare();
    await t.yani.patch('/api/settings').send({ openHolidays: ['2026-12-08'] });
    expect((await t.day('2026-12-08')).free).toBe(3);
    expect((await t.close({ from: '2026-12-07', to: '2026-12-08' })).status).toBe(201);
    expect(await t.day('2026-12-08')).toMatchObject({ open: false, closedReason: 'Cerrado', free: 0 });
  });

  it('dos toques seguidos no los cierran dos veces: queda el último cartel', async () => {
    const t = await prepare();
    await Promise.all([t.close(HOLIDAYS), t.close(HOLIDAYS), t.close(HOLIDAYS)]);
    expect(await t.closures()).toHaveLength(1);
    await t.close({ ...HOLIDAYS, message: 'Estamos de obra' });
    expect(await t.closures()).toEqual([
      expect.objectContaining({ ...HOLIDAYS, message: 'Estamos de obra' }),
    ]);
  });

  it('se cambian y se vuelven a abrir', async () => {
    const t = await prepare();
    const { id } = (await t.close(HOLIDAYS)).body.settings.closures[0];
    await t.close({ from: '2027-01-04', to: '2027-01-04' });
    const one = (who, method, body) => who[method](`/api/settings/closures/${id}`).send(body);

    const longer = { from: '2026-12-11', to: '2026-12-26', message: 'Volvemos después de Navidad' };
    expect((await one(t.yani, 'patch', longer)).body.settings.closures[0]).toEqual({ id, ...longer });
    expect((await t.day('2026-12-10')).free).toBe(3);
    expect((await t.day('2026-12-23')).free).toBe(0);
    const clash = await one(t.yani, 'patch', { from: '2027-01-04', to: '2027-01-04' });
    expect(clash.status).toBe(409);
    expect(clash.body.error.message).toBe('Esos mismos días ya los cerraste.');
    expect((await one(t.yani, 'patch', { ...longer, message: '' })).body.settings.closures[0].message).toBe(
      '',
    );
    expect((await one(t.yani, 'patch', { from: '2026-11-20', to: '2026-11-24' })).status).toBe(400); // ya pasaron
    await t.yani.patch('/api/settings').send({ closedDates: ['2026-12-24'] });
    expect((await one(t.yani, 'patch', longer)).body.settings.closedDates).toEqual([]); // quedó adentro

    expect((await one(t.yani, 'delete')).body.settings.closures).toHaveLength(1);
    expect((await t.day('2026-12-23')).free).toBe(3);
    expect((await one(t.yani, 'delete')).status).toBe(200); // ya estaban abiertos: queda igual
    expect((await one(t.yani, 'patch', longer)).status).toBe(404);
  });

  it('las fechas que se cerraban de a una siguen cerradas, y se abren junto con el cierre que las tapa', async () => {
    const t = await prepare();
    await t.yani.patch('/api/settings').send({ closedDates: ['2026-12-10', '2026-12-28'] });
    expect((await t.day('2026-12-10')).closedReason).toBe('Cerrado');
    const { settings } = (await t.close(HOLIDAYS)).body;
    expect(settings.closedDates).toEqual(['2026-12-28']);
    await t.yani.delete(`/api/settings/closures/${settings.closures[0].id}`);
    expect((await t.day('2026-12-10')).free).toBe(3);
    expect((await t.day('2026-12-28')).free).toBe(0);
  });

  it('un rato publicado en un día cerrado, si lo reserva otra, se sigue viendo ocupado: si lo cancela, queda libre', async () => {
    const t = await prepare();
    await t.close(HOLIDAYS);
    const window = { boxId: t.box, date: '2026-12-14', start: H(8), end: H(12) };
    expect((await t.yani.post('/api/agenda/windows').send(window)).status).toBe(201);
    expect((await t.book('2026-12-14')).status).toBe(201);
    const martin = await loginAs(t.app, 'martin');
    expect((await t.day('2026-12-14', martin)).boxes[t.box]).toEqual([
      expect.objectContaining({ kind: 'ocupado', start: H(8), end: H(12) }),
    ]);
  });

  it('lo que tapó un bloqueo de todas las semanas figura ocupado el primer día, no en cada semana cerrada', async () => {
    const t = await prepare();
    const at = { boxId: t.box, date: '2026-12-09', start: H(20), end: H(22) };
    expect((await t.yani.post('/api/agenda/windows').send(at)).status).toBe(201);
    const { boxId, ...block } = at;
    const weekly = { ...block, boxIds: [boxId], weekly: true };
    expect((await t.yani.post('/api/agenda/blocks').send(weekly)).status).toBe(201);
    await t.close(HOLIDAYS);
    const night = async (date) => (await t.day(date)).boxes[t.box].filter((i) => i.start === H(20));
    expect(await night('2026-12-09')).toEqual([expect.objectContaining({ kind: 'ocupado' })]);
    expect(await night('2026-12-16')).toEqual([]);
    expect(await night('2026-12-23')).toEqual([expect.objectContaining({ kind: 'ocupado' })]); // ese miércoles abre
  });

  it('para Ajustes: cuántas reservas y horarios extra quedan cada día, sin lo de hoy que ya empezó', async () => {
    const t = await prepare();
    await t.close(HOLIDAYS);
    const publish = async (date, start, end) => {
      const body = { boxId: t.box, date, start: H(start), end: H(end) };
      expect((await t.yani.post('/api/agenda/windows').send(body)).status).toBe(201);
    };
    const left = async (date) => {
      const { booked, published } = (await t.yani.get('/api/settings/holidays')).body;
      return [booked[date] ?? 0, published[date] ?? 0];
    };
    expect(await left('2026-12-15')).toEqual([0, 0]);
    await publish('2026-12-15', 8, 12);
    await publish('2026-12-15', 14, 16);
    await publish('2026-12-15', 18, 20);
    expect(await left('2026-12-15')).toEqual([0, 3]);
    expect((await t.book('2026-12-15')).status).toBe(201); // de 8 a 12: ya no está para reservar
    const weekly = { boxIds: [t.box], date: '2026-12-01', start: H(18), end: H(20), weekly: true };
    expect((await t.yani.post('/api/agenda/blocks').send(weekly)).status).toBe(201); // y el último, tapado
    expect(await left('2026-12-15')).toEqual([1, 1]);
    t.setNow(new Date('2026-12-15T12:00:00Z')); // las 9 de ese día: el turno está en curso
    expect(await left('2026-12-15')).toEqual([0, 1]);
    t.setNow(new Date('2026-12-15T18:00:00Z'));
    expect(await left('2026-12-15')).toEqual([0, 0]);
  });

  it('a una profesional los ajustes no le cuentan qué días se va a cerrar: se entera por el cartel', async () => {
    const t = await prepare();
    await t.close({ from: '2027-07-05', to: '2027-07-31', message: 'Cerramos por viaje' });
    const { settings } = (await t.laura.get('/api/settings')).body;
    for (const key of ['closures', 'closedDates']) expect(settings).not.toHaveProperty(key);
    expect((await request(t.app).get('/api/public/branding')).body.notice).toBeNull();
    expect(await t.closures()).toHaveLength(1);
  });

  it('solo la administradora', async () => {
    const t = await prepare();
    const { id } = (await t.close(HOLIDAYS)).body.settings.closures[0];
    const asked = (who) => [
      who.post('/api/settings/closures').send(HOLIDAYS),
      who.patch(`/api/settings/closures/${id}`).send(HOLIDAYS),
      who.delete(`/api/settings/closures/${id}`),
    ];
    for (const res of await Promise.all(asked(t.laura))) expect(res.status).toBe(403);
    for (const res of await Promise.all(asked(request(t.app)))) expect(res.status).toBe(401);
    expect(await t.closures()).toHaveLength(1);
  });

  it('dice qué está mal en las fechas o en el cartel', async () => {
    const t = await prepare();
    const wrong = async (body) => {
      const res = await t.close({ ...HOLIDAYS, ...body });
      expect(res.status).toBe(400);
      return res.body.error.message;
    };
    expect(await wrong({ from: '2026-12-20' })).toMatch(/^El último día tiene que ser el mismo/);
    expect(await wrong({ to: '2027-12-19' })).toBe('Revisá las fechas: se cierran hasta 200 días seguidos.');
    expect(await wrong({ from: '2026-11-20', to: '2026-11-24' })).toBe('Esos días ya pasaron.');
    expect(await wrong({ from: '2030-01-04', to: '2030-01-05' })).toMatch(/^Revisá el año/);
    expect(await wrong({ message: 'x'.repeat(121) })).toMatch(/^Acortá el cartel/);
    expect(await wrong({ to: '19/12/2026' })).toMatch(/fecha/);
    expect(await wrong({ hasta: '2026-12-19' })).toBeTruthy();
    expect(await t.closures()).toEqual([]);
    // Ya empezó: se puede cerrar desde ayer, y desde hoy mismo.
    expect((await t.close({ from: '2026-11-24', to: '2026-11-25' })).status).toBe(201);
  });

  it('el cartel se ve sin entrar, mientras dura', async () => {
    const t = await prepare();
    const notice = async () => (await request(t.app).get('/api/public/branding')).body.notice;
    expect(await notice()).toBeNull();
    const { body } = await t.close(HOLIDAYS);
    const shown = { text: HOLIDAYS.message, from: HOLIDAYS.from, to: HOLIDAYS.to, back: '2026-12-21' };
    expect(await notice()).toEqual({ ...shown, bookable: true });
    t.setNow(new Date('2026-12-21T02:59:00Z')); // domingo 20, 23:59 en Argentina
    expect(await notice()).toMatchObject(shown);
    t.setNow(new Date('2026-12-21T03:00:00Z'));
    expect(await notice()).toBeNull();
    t.setNow(new Date('2026-12-10T12:00:00Z'));
    await t.yani.delete(`/api/settings/closures/${body.settings.closures[0].id}`);
    expect(await notice()).toBeNull();
  });
});

describe('qué cartel va cada día', () => {
  const settings = (closures, more) => ({
    openDays: [1, 2, 3, 4, 5, 6],
    bookingWeeksAhead: 4,
    closures,
    ...more,
  });
  const SUMMER = { from: '2027-01-04', to: '2027-01-23', message: 'Cerramos por vacaciones' };
  const textOn = (s, date) => noticeOn(s, date)?.text ?? null;

  it('aparece cuando esas fechas se pueden reservar y se va el día que vuelve a atender', () => {
    const s = settings([SUMMER]);
    expect(noticeOn(s, '2026-12-06')).toBeNull(); // hasta el domingo se reserva hasta el 3/1
    const sign = { text: SUMMER.message, from: SUMMER.from, to: SUMMER.to, back: '2027-01-25' };
    expect(noticeOn(s, '2026-12-07')).toEqual({ ...sign, bookable: false });
    expect(noticeOn(s, '2026-12-28')).toEqual({ ...sign, bookable: true });
    expect(noticeOn(s, '2027-01-24')).toEqual({ ...sign, bookable: true }); // el domingo todavía no volvió
    expect(noticeOn(s, '2027-01-25')).toBeNull();
    const midweek = settings([{ ...SUMMER, from: '2027-01-07' }]); // un jueves: se ve cuando se abre esa semana
    expect(noticeOn(midweek, '2026-12-06')).toBeNull();
    expect(noticeOn(midweek, '2026-12-07')).not.toBeNull();
  });

  it('vuelve el primer día que se atiende: saltea los feriados y los otros días cerrados', () => {
    const carnival = { from: '2027-02-01', to: '2027-02-06', message: 'De viaje' };
    expect(noticeOn(settings([carnival]), '2027-02-02').back).toBe('2027-02-10'); // lunes y martes, Carnaval
    expect(noticeOn(settings([carnival], { openHolidays: ['2027-02-08'] }), '2027-02-02').back).toBe(
      '2027-02-08',
    );
    const works = { from: '2027-01-25', to: '2027-01-30', message: '' };
    expect(noticeOn(settings([SUMMER, works]), '2027-01-10').back).toBe('2027-02-01');
    const always = { from: '2027-01-01', to: '2027-06-30', message: '' };
    expect(noticeOn(settings([SUMMER, always]), '2027-01-10').back).toBeNull(); // no se sabe cuándo
  });

  it('con más de uno, va el de los días que están cerrados ahora', () => {
    const party = { from: '2026-12-24', to: '2027-01-02', message: 'Felices fiestas' };
    const s = settings([{ from: '2027-01-08', to: '2027-01-08', message: '' }, SUMMER, party]);
    expect(textOn(s, '2026-12-20')).toBe('Felices fiestas'); // el primero que viene
    expect(textOn(s, '2027-01-02')).toBe('Felices fiestas');
    expect(textOn(s, '2027-01-04')).toBe('Cerramos por vacaciones');
    expect(closedReason(s, '2027-01-08')).toBe('Cerramos por vacaciones'); // el que tiene cartel
    expect(noticeOn(settings([{ ...SUMMER, message: '' }]), '2027-01-10')).toBeNull();
    expect(noticeOn({ openDays: [1] }, '2027-01-10')).toBeNull(); // ajustes de antes, sin cierres
  });

  it('si hoy está cerrado sin cartel y sigue de largo con otro que sí tiene, es un solo cierre', () => {
    const works = { from: '2027-01-25', to: '2027-01-30', message: 'Cerramos por arreglos' };
    const quiet = { ...SUMMER, message: '' };
    const on = (date, ...closures) => {
      const { text, from, back } = noticeOn(settings(closures), date);
      return [text, from, back];
    };
    const one = ['Cerramos por arreglos', '2027-01-04', '2027-02-01'];
    expect(on('2027-01-05', quiet, works)).toEqual(one);
    expect(on('2027-01-25', quiet, works)).toEqual(['Cerramos por arreglos', '2027-01-25', '2027-02-01']);
    expect(on('2027-01-03', quiet, works)[1]).toBe('2027-01-25'); // todavía no cerró
    // Con un día abierto en el medio son dos: hoy está cerrado, y el cartel es de los que vienen.
    expect(on('2027-01-05', quiet, { ...works, from: '2027-01-26' })[1]).toBe('2027-01-26');
  });

  it('con dos seguidos, el domingo antes de volver queda el último que terminó', () => {
    const party = { from: '2026-12-24', to: '2027-01-02', message: 'Felices fiestas' };
    const both = settings([party, SUMMER]);
    expect(textOn(both, '2027-01-03')).toBe('Felices fiestas');
    expect(textOn(both, '2027-01-23')).toBe('Cerramos por vacaciones');
    expect(textOn(both, '2027-01-24')).toBe('Cerramos por vacaciones');
    const inside = { from: '2027-01-07', to: '2027-01-08', message: 'Estamos pintando' };
    expect(textOn(settings([SUMMER, inside]), '2027-01-24')).toBe('Cerramos por vacaciones');
  });
});
