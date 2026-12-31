import { beforeEach, describe, expect, it } from 'vitest';
import { loginAs, makeApp, seed } from './helpers.js';

const DAY = '2026-11-27';
const H = (h) => h * 60;

describe('el precio arreglado con una profesional', () => {
  let yanina;
  let laura;
  let users;
  let boxes;
  beforeEach(async () => {
    const { app } = makeApp();
    ({ users, boxes } = await seed());
    yanina = await loginAs(app, 'yanina');
    laura = await loginAs(app, 'laura');
    // El Box 3 tiene su propio precio: el arreglo también le tiene que ganar a ese.
    await yanina.patch(`/api/boxes/${boxes[2]._id}`).send({ pricePerHour: 18000 });
  });
  const arrange = (agreedPrice, who = yanina) =>
    who.patch(`/api/users/${users.laura._id}/profile`).send({ agreedPrice });
  const pricesFor = async (who) => {
    const { body } = await who.get(`/api/agenda?from=${DAY}&to=${DAY}`);
    const free = Object.values(body.days[0].boxes)
      .flat()
      .filter((i) => i.kind === 'libre');
    return { agreed: body.agreedPrice, slots: [...new Set(free.map((i) => i.price))] };
  };
  const book = (who, i, extra) =>
    who.post('/api/bookings').send({
      boxId: String(boxes[i]._id),
      dates: [DAY],
      start: H(16),
      end: H(20),
      payType: 'total',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 1,
      ...extra,
    });

  it('vale en cualquier consultorio, también en el que tiene su propio precio, y solo para ella', async () => {
    const martin = await pricesFor(yanina);
    expect((await arrange(100)).body.user.agreedPrice).toBe(100);
    expect(await pricesFor(laura)).toEqual({ agreed: 100, slots: [400] });
    expect(await pricesFor(yanina)).toEqual(martin); // la agenda de la administradora no cambia
    for (const i of [1, 2]) {
      const res = await book(laura, i, { dates: [i === 1 ? DAY : '2026-11-28'] });
      expect(res.status).toBe(201);
      expect(res.body.reservations[0]).toMatchObject({ pricePerHour: 100, total: 400 });
    }
    expect((await laura.get('/api/auth/session')).body.user.agreedPrice).toBe(100);
  });

  it('también cuando el turno lo carga la administradora', async () => {
    await arrange(100);
    const res = await yanina.post('/api/bookings/admin').send({
      tenantId: String(users.laura._id),
      boxId: String(boxes[2]._id),
      date: DAY,
      start: H(16),
      end: H(20),
      charge: 'total',
      method: 'efectivo',
    });
    expect(res.body.reservation).toMatchObject({ total: 400, paid: 400 });
  });

  it('las reservas hechas antes siguen con su precio, y al sacarlo vuelve el de siempre', async () => {
    const before = (await book(laura, 1)).body.reservations[0];
    await arrange(100);
    const mine = (await laura.get('/api/bookings/mine')).body.reservations;
    expect(mine.find((r) => r.id === before.id).total).toBe(before.total);
    expect((await arrange(null)).body.user.agreedPrice).toBeNull();
    expect(await pricesFor(laura)).toEqual({ agreed: null, slots: [40000, 72000] });
  });

  it('lo pone solo la administradora, y tiene que ser un número sin centavos de $1 o más', async () => {
    expect((await arrange(1, laura)).status).toBe(403);
    for (const bad of [0, -5, 10.5, '100']) expect((await arrange(bad)).status).toBe(400);
    expect((await arrange(0)).body.error.message).toBe('El precio arreglado tiene que ser de $1 o más.');
  });
});
