import { describe, it, expect } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Reservation } from '../src/DAO/mongo/models/index.js';
import { closedReason, holidayName, holidaysBetween } from '../src/utils/holidays.util.js';

const H = (h) => h * 60;
const dates = (year) => holidaysBetween(`${year}-01-01`, `${year}-12-31`).map((h) => h.date.slice(5));

describe('feriados nacionales (Ley 27.399)', () => {
  it('coinciden con los calendarios de 2026 y 2027, con los trasladables corridos al lunes', () => {
    // prettier-ignore
    expect(dates(2026)).toEqual([
      '01-01', '02-16', '02-17', '03-24', '04-02', '04-03', '05-01', '05-25', '06-15', '06-20',
      '07-09', '08-17', '10-12', '11-23', '12-08', '12-25',
    ]);
    // prettier-ignore
    expect(dates(2027)).toEqual([
      '01-01', '02-08', '02-09', '03-24', '03-26', '04-02', '05-01', '05-25', '06-20', '06-21',
      '07-09', '08-16', '10-11', '11-20', '12-08', '12-25',
    ]);
  });

  it('sirve para otros años y junta dos feriados del mismo día', () => {
    expect(holidayName('2030-04-19')).toBe('Viernes Santo');
    expect(holidayName('2021-04-02')).toBe('Día del Veterano y de los Caídos en Malvinas y Viernes Santo');
    expect(holidayName('2026-12-24')).toBeNull();
    expect(holidaysBetween('2026-12-20', '2027-01-05').map((h) => h.name)).toEqual(['Navidad', 'Año Nuevo']);
  });

  it('la administradora puede abrir un feriado o cerrar otro día', () => {
    expect(closedReason({}, '2026-12-25')).toBe('Feriado: Navidad');
    expect(closedReason({ openHolidays: ['2026-12-25'] }, '2026-12-25')).toBeNull();
    expect(closedReason({ closedDates: ['2026-12-07'] }, '2026-12-07')).toBe('Cerrado');
    expect(closedReason({}, '2026-12-07')).toBeNull();
  });
});

describe('feriados en la agenda', () => {
  async function prepare() {
    const ctx = makeApp();
    const { boxes, users } = await seed();
    const box = String(boxes[1]._id);
    const laura = await loginAs(ctx.app, 'laura');
    const yanina = await loginAs(ctx.app, 'yanina');
    const day = async (date, who = laura) => {
      const res = await who.get('/api/agenda').query({ from: date, to: date });
      const [d] = res.body.days;
      return { ...d, free: d.boxes[box].filter((i) => i.kind === 'libre').length };
    };
    const settings = (patch) => yanina.patch('/api/settings').send(patch);
    const adminBook = (date) =>
      yanina.post('/api/bookings/admin').send({
        tenantId: String(users.laura._id),
        boxId: box,
        date,
        start: H(8),
        end: H(12),
        charge: 'total',
        method: 'efectivo',
      });
    return { ctx, box, users, laura, yanina, day, settings, adminBook };
  }

  it('un feriado aparece cerrado y no se puede reservar, hasta que ella lo abre', async () => {
    const t = await prepare();
    expect(await t.day('2026-12-08')).toMatchObject({
      open: false,
      closedReason: 'Feriado: Inmaculada Concepción',
      free: 0,
    });
    expect(await t.day('2026-12-09')).toMatchObject({ open: true, closedReason: null, free: 3 });
    expect((await t.adminBook('2026-12-08')).status).toBe(409);

    expect((await t.settings({ openHolidays: ['2026-12-08'] })).status).toBe(200);
    expect(await t.day('2026-12-08')).toMatchObject({ open: true, closedReason: null, free: 3 });
    expect((await t.adminBook('2026-12-08')).status).toBe(201);
  });

  it('cierra otro día, sin tocar lo que ya estaba reservado', async () => {
    const t = await prepare();
    expect((await t.adminBook('2026-12-07')).status).toBe(201);
    expect(
      (await t.settings({ closedDates: ['2026-12-07', '2026-12-07'] })).body.settings.closedDates,
    ).toEqual(['2026-12-07']);
    const day = await t.day('2026-12-07');
    expect(day).toMatchObject({ open: false, closedReason: 'Cerrado', free: 0 });
    expect(day.boxes[t.box]).toEqual([expect.objectContaining({ kind: 'reserva', mine: true })]);
    expect(await Reservation.countDocuments({ date: '2026-12-07', status: 'confirmada' })).toBe(1);

    const { body } = await t.yanina.get('/api/settings/holidays');
    expect(body.holidays[0]).toEqual({ date: '2026-12-08', name: 'Inmaculada Concepción' });
    expect(body.booked['2026-12-07']).toBe(1);
    expect((await t.laura.get('/api/settings/holidays')).status).toBe(403);
    expect((await t.settings({ closedDates: ['7/12/2026'] })).status).toBe(400);
  });

  it('en un feriado igual se puede publicar un rato suelto', async () => {
    const t = await prepare();
    const win = await t.yanina
      .post('/api/agenda/windows')
      .send({ boxId: t.box, date: '2026-12-08', start: H(9), end: H(11) });
    expect(win.status).toBe(201);
    expect(await t.day('2026-12-08')).toMatchObject({ open: false, free: 1 });
  });
});
