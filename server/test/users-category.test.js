import { beforeEach, describe, expect, it } from 'vitest';
import { loginAs, makeApp, seed } from './helpers.js';

describe('la categoría de cada profesional en la lista de la administradora', () => {
  let yanina;
  let laura;
  let users;
  beforeEach(async () => {
    const ctx = makeApp();
    ({ users } = await seed());
    yanina = await loginAs(ctx.app, 'yanina');
    laura = await loginAs(ctx.app, 'laura');
  });

  it('manda el nombre y el precio por hora de la categoría', async () => {
    const cat = (
      await yanina.post('/api/catalog/categories').send({ name: 'Esteticistas', pricePerHour: 6000 })
    ).body.category;
    await yanina.patch(`/api/users/${users.laura._id}/profile`).send({ category: cat.id });

    const list = (await yanina.get('/api/users')).body.users;
    expect(list.find((u) => u.id === String(users.laura._id)).category).toEqual({
      id: cat.id,
      name: 'Esteticistas',
      pricePerHour: 6000,
    });
  });

  it('la reserva que carga la administradora se cobra con ese mismo precio', async () => {
    const cat = (
      await yanina.post('/api/catalog/categories').send({ name: 'Esteticistas', pricePerHour: 6000 })
    ).body.category;
    await yanina.patch(`/api/users/${users.laura._id}/profile`).send({ category: cat.id });
    const boxes = (await yanina.get('/api/boxes')).body.boxes;
    const box = boxes.find((b) => !Number.isFinite(b.pricePerHour));
    const agenda = (await yanina.get('/api/agenda?from=2026-11-26&to=2026-11-28')).body;
    const day = agenda.days.find((d) => d.boxes[box.id]?.some((i) => i.kind === 'libre'));
    const free = day.boxes[box.id].find((i) => i.kind === 'libre');
    const res = await yanina.post('/api/bookings/admin').send({
      tenantId: String(users.laura._id),
      boxId: box.id,
      date: day.date,
      start: free.start,
      end: free.end,
      charge: 'total',
      method: 'efectivo',
    });
    expect(res.status).toBe(201);
    const listed = (await yanina.get('/api/users')).body.users.find((u) => u.id === String(users.laura._id));
    const expected = ((free.end - free.start) / 60) * listed.category.pricePerHour;
    expect(res.body.reservation).toMatchObject({ total: expected, paid: expected });
  });

  it('a la profesional, en su sesión, le llega el identificador de su categoría', async () => {
    const cat = (
      await yanina.post('/api/catalog/categories').send({ name: 'Esteticistas', pricePerHour: 6000 })
    ).body.category;
    await yanina.patch(`/api/users/${users.laura._id}/profile`).send({ category: cat.id });
    expect((await laura.get('/api/auth/me')).body.user.category.id).toBe(cat.id);
  });
});
