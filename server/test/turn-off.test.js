import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Machine, Reservation } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;
/** Un momento del miércoles 25/11/2026, en hora de Argentina. */
const at = (time) => new Date(`2026-11-25T${time}:00-03:00`);

describe('desactivar un consultorio o un equipo', () => {
  let ctx;
  let users;
  let boxes;
  let yanina;
  beforeEach(async () => {
    ctx = makeApp();
    ({ users, boxes } = await seed());
    yanina = await loginAs(ctx.app, 'yanina');
  });
  const turnOff = (box) => yanina.patch(`/api/boxes/${box._id}`).send({ active: false });
  const turn = (over = {}) =>
    Reservation.create({
      tenant: users.laura._id,
      box: boxes[2]._id,
      date: '2026-11-25',
      start: H(8),
      end: H(12),
      payType: 'total',
      method: 'mp',
      total: 40000,
      paid: 40000,
      status: 'confirmada',
      payments: [],
      ...over,
    });

  it('dice cuántas reservas tiene el consultorio por delante y hasta cuándo', async () => {
    const many = await turnOff(boxes[0]);
    expect(many.status).toBe(409);
    expect(many.body.error.message).toBe(
      'Ese consultorio tiene 3 reservas por delante, hasta el jueves 10 de diciembre: cambialas o cancelalas antes de desactivarlo.',
    );
    await Reservation.deleteMany({ box: boxes[0]._id, date: { $gt: '2026-12-03' } });
    expect((await turnOff(boxes[0])).body.error.message).toBe(
      'Ese consultorio tiene una reserva por delante, el jueves 3 de diciembre: cambiala o cancelala antes de desactivarlo.',
    );
  });

  it('un turno de hoy que ya terminó no lo impide; uno que está en curso, hasta que termina', async () => {
    await Reservation.deleteMany({ box: boxes[2]._id });
    await turn();
    ctx.setNow(at('10:00'));
    expect((await turnOff(boxes[2])).body.error.message).toBe(
      'Ese consultorio tiene un turno en curso: vas a poder desactivarlo cuando termine, a las 12:00.',
    );
    ctx.setNow(at('12:01'));
    expect((await turnOff(boxes[2])).status).toBe(200);
  });

  it('una reserva cancelada, o una que venció sin pagar, tampoco cuenta', async () => {
    await Reservation.deleteMany({ box: boxes[2]._id });
    await turn({ date: '2026-12-09', status: 'cancelada' });
    await turn({ date: '2026-12-09', status: 'pendiente_pago', holdUntil: at('09:59') });
    const held = await turn({ date: '2026-12-09', status: 'pendiente_pago', holdUntil: at('10:05') });
    ctx.setNow(at('10:00'));
    expect((await turnOff(boxes[2])).body.error.message).toMatch(/una reserva por delante, el miércoles 9 /);
    await Reservation.deleteOne({ _id: held._id });
    expect((await turnOff(boxes[2])).status).toBe(200);
  });

  it('lo que cobró en el mes sigue en los ingresos, y se muestra aunque ya no se alquile', async () => {
    const stats = async () => (await yanina.get('/api/stats')).body;
    const before = await stats();
    expect(before.income).toBe(160000);
    // El Box 3 cobró en noviembre (25 y 28): se queda sin lo que tenía por delante y se desactiva.
    await Reservation.deleteMany({ box: boxes[2]._id, date: { $gt: '2026-11-28' } });
    ctx.setNow(new Date('2026-11-29T13:00:00Z'));
    expect((await turnOff(boxes[2])).status).toBe(200);
    const after = await stats();
    expect(after.income).toBe(160000);
    expect(after.byBox.map((x) => [x.box.name, x.box.active, x.income])).toEqual([
      ['Box 1', true, 40000],
      ['Box 2', true, 60000],
      ['Box 3', false, 60000],
    ]);
    // Al mes siguiente, que no cobró nada, ya no aparece. Los activos sí, aunque estén en cero.
    await Reservation.deleteMany({ date: { $gte: '2026-12-01' } });
    ctx.setNow(new Date('2026-12-02T13:00:00Z'));
    expect((await stats()).byBox.map((x) => [x.box.name, x.income])).toEqual([
      ['Box 1', 0],
      ['Box 2', 0],
    ]);
  });

  it('un equipo desactivado dice cuántas reservas por delante lo tienen, solo a la administradora', async () => {
    const [radio, laser] = await Machine.find().sort({ order: 1 });
    const whole = { machine: radio._id, name: radio.name, pricePerHour: 3000 };
    const rented = (start) => ({ ...whole, start: H(start), end: H(start + 1), amount: 3000 });
    await turn({ date: '2026-11-24', machines: [whole] }); // ya pasó
    await turn({ date: '2026-12-09', machines: [whole] });
    await turn({ date: '2026-12-10', machines: [rented(8), rented(10)] }); // dos veces en el mismo turno: una reserva
    await turn({ date: '2026-12-11', machines: [whole], status: 'cancelada' });
    await turn({ date: '2026-12-12', machines: [{ ...whole, machine: laser._id, name: laser.name }] });
    const list = async (who) => (await who.get('/api/catalog/machines')).body.machines;
    expect((await list(yanina)).some((m) => 'booked' in m)).toBe(false); // mientras se alquila, no hace falta
    const off = await yanina.patch(`/api/catalog/machines/${radio._id}`).send({ active: false });
    expect(off.body.machine.active).toBe(false);
    expect((await list(yanina)).map((m) => [m.name, m.active, m.booked])).toEqual([
      ['Radiofrecuencia', false, 2],
      ['Depiladora láser', true, undefined],
    ]);
    const laura = await loginAs(ctx.app, 'laura');
    expect((await list(laura)).map((m) => m.name)).toEqual(['Depiladora láser']);
  });
});
