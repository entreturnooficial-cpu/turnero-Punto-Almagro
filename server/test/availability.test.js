import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, seed, loginAs } from './helpers.js';
import { Window, Block, Reservation } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;
const cell = (agenda, date, boxId) => agenda.days.find((d) => d.date === date).boxes[boxId];
const kinds = (items) => items.map((i) => `${i.kind} ${i.start / 60}-${i.end / 60}`);

describe('agenda', () => {
  let ctx;
  let data;
  let b1;
  let b2;
  beforeEach(async () => {
    ctx = makeApp();
    data = await seed();
    [b1, b2] = data.boxes.map((b) => String(b._id));
  });

  it('pide sesión y cuenta aprobada', async () => {
    expect((await request(ctx.app).get('/api/agenda?from=2026-11-23&to=2026-11-29')).status).toBe(401);
    const caro = await loginAs(ctx.app, 'carolina');
    expect((await caro.get('/api/agenda?from=2026-11-23&to=2026-11-29')).status).toBe(403);
  });

  it('valida el rango de fechas', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    expect((await laura.get('/api/agenda?from=2026-11-23')).status).toBe(400);
    expect((await laura.get('/api/agenda?from=2026-11-29&to=2026-11-23')).status).toBe(400);
    expect((await laura.get('/api/agenda?from=2026-11-01&to=2027-01-31')).status).toBe(400);
  });

  it('el inquilino ve libres con precio, lo suyo y lo ajeno como ocupado sin nombres', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const res = await laura.get('/api/agenda?from=2026-11-23&to=2026-12-06');
    expect(res.status).toBe(200);
    expect(res.body.today).toBe('2026-11-25');
    expect(res.body.boxes.map((b) => b.name)).toEqual(['Box 1', 'Box 2', 'Box 3']);

    // Jueves 26, Box 1: bloqueo de Yanina (ocupado) + rato publicado + turno de la tarde
    expect(kinds(cell(res.body, '2026-11-26', b1))).toEqual(['ocupado 8-14', 'libre 14-16', 'libre 16-20']);
    expect(cell(res.body, '2026-11-26', b1)[1]).toMatchObject({ extra: true, price: 20000 });

    // Lunes 23, Box 1: su propia reserva
    expect(cell(res.body, '2026-11-23', b1)[0]).toMatchObject({ kind: 'reserva', mine: true });

    // Martes 24, Box 2: reserva de Martín → ocupado
    expect(cell(res.body, '2026-11-24', b2)[1]).toEqual({ kind: 'ocupado', start: H(12), end: H(16) });

    const text = JSON.stringify(res.body);
    for (const leak of ['Martín', 'Sofía', 'Nutricionista', 'Pacientes propios', 'paid']) {
      expect(text).not.toContain(leak);
    }
    expect(text).not.toContain('hueco');
  });

  it('la admin ve nombres, notas y huecos sin publicar', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const res = await yanina.get('/api/agenda?from=2026-11-23&to=2026-12-06');
    expect(cell(res.body, '2026-11-24', b2)[1].reservation.tenant.name).toBe('Martín Ruiz');
    // Martes 1/12, Box 1: bloqueo sin rato publicado → queda un hueco de 14 a 16
    expect(kinds(cell(res.body, '2026-12-01', b1))).toEqual(['bloqueo 8-14', 'hueco 14-16', 'libre 16-20']);
    expect(cell(res.body, '2026-12-01', b1)[0].note).toBe('Pacientes propios');
  });

  it('una reserva cancelada libera el horario', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const res = await laura.get('/api/agenda?from=2026-12-05&to=2026-12-05');
    // Sábado 5/12, Box 2 16-20: la reserva cancelada del seed no ocupa
    expect(kinds(cell(res.body, '2026-12-05', b2))).toContain('libre 16-20');
  });
});

describe('bloqueos y ratos libres (admin)', () => {
  let ctx;
  let b1;
  let b2;
  let yanina;
  beforeEach(async () => {
    ctx = makeApp();
    const data = await seed();
    [b1, b2] = data.boxes.map((b) => String(b._id));
    yanina = await loginAs(ctx.app, 'yanina');
  });

  it('un inquilino no puede bloquear', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const res = await laura
      .post('/api/agenda/blocks')
      .send({ boxId: b2, date: '2026-11-27', start: H(8), end: H(12) });
    expect(res.status).toBe(403);
  });

  it('bloquea un horario libre y deja de estar disponible', async () => {
    const res = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b2, date: '2026-11-28', start: H(8), end: H(12), note: 'Uso propio' });
    expect(res.status).toBe(201);
    const laura = await loginAs(ctx.app, 'laura');
    const ag = await laura.get('/api/agenda?from=2026-11-28&to=2026-11-28');
    expect(kinds(cell(ag.body, '2026-11-28', b2))[0]).toBe('ocupado 8-12');
  });

  it('no bloquea sobre una reserva y dice de quién es', async () => {
    const res = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b2, date: '2026-11-24', start: H(12), end: H(14) });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      'El Mar 24/11 en ese horario hay una reserva de Martín Ruiz (12:00 a 16:00). Cancelala o cambiala de día primero.',
    );
  });

  it('no bloquea dos veces lo mismo ni acepta rangos al revés', async () => {
    const dup = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b1, date: '2026-11-26', start: H(9), end: H(10) });
    expect(dup.status).toBe(409);
    const rev = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b2, date: '2026-11-27', start: H(12), end: H(8) });
    expect(rev.status).toBe(400);
    const odd = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b2, date: '2026-11-27', start: 485, end: H(12) });
    expect(odd.status).toBe(400);
  });

  it('al bloquear quita el rato publicado que pisa, y deshacer lo restaura', async () => {
    const res = await yanina
      .post('/api/agenda/blocks')
      .send({ boxId: b1, date: '2026-11-26', start: H(14), end: H(20) });
    expect(res.status).toBe(201);
    expect(res.body.removedWindows).toHaveLength(1);
    expect(await Window.countDocuments({ date: '2026-11-26' })).toBe(0);

    const undo = await yanina.delete(`/api/agenda/blocks/${res.body.block.id}?undo=true`);
    expect(undo.status).toBe(200);
    expect(undo.body.restoredWindows).toHaveLength(1);
    expect(await Window.countDocuments({ date: '2026-11-26' })).toBe(1);
  });

  it('liberar un bloqueo vuelve a mostrar los turnos', async () => {
    const block = await Block.findOne({ date: '2026-12-01' });
    expect((await yanina.delete(`/api/agenda/blocks/${block._id}`)).status).toBe(200);
    const ag = await yanina.get('/api/agenda?from=2026-12-01&to=2026-12-01');
    expect(kinds(cell(ag.body, '2026-12-01', b1))).toEqual(['libre 8-12', 'libre 12-16', 'libre 16-20']);
  });

  it('publica un rato libre en un hueco', async () => {
    const res = await yanina
      .post('/api/agenda/windows')
      .send({ boxId: b1, date: '2026-12-01', start: H(14), end: H(16) });
    expect(res.status).toBe(201);
    const laura = await loginAs(ctx.app, 'laura');
    const ag = await laura.get('/api/agenda?from=2026-12-01&to=2026-12-01');
    expect(cell(ag.body, '2026-12-01', b1)[1]).toMatchObject({
      kind: 'libre',
      extra: true,
      start: H(14),
      price: 20000,
    });

    expect((await yanina.delete(`/api/agenda/windows/${res.body.window.id}`)).status).toBe(204);
  });

  it('no publica ratos que se superponen o que ya pasaron', async () => {
    const over = await yanina
      .post('/api/agenda/windows')
      .send({ boxId: b1, date: '2026-12-01', start: H(13), end: H(15) });
    expect(over.status).toBe(409);
    const past = await yanina
      .post('/api/agenda/windows')
      .send({ boxId: b2, date: '2026-11-24', start: H(20), end: H(21) });
    expect(past.status).toBe(400);
  });

  it('dos bloqueos simultáneos del mismo horario: uno gana y el otro recibe 409', async () => {
    const body = { boxId: b2, date: '2026-11-28', start: H(16), end: H(20) };
    const [a, b] = await Promise.all([
      yanina.post('/api/agenda/blocks').send(body),
      yanina.post('/api/agenda/blocks').send(body),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await Block.countDocuments({ box: b2, date: '2026-11-28' })).toBe(1);
  });
});

describe('ajustes y boxes', () => {
  let ctx;
  let data;
  beforeEach(async () => {
    ctx = makeApp();
    data = await seed();
  });

  it('todos los logueados leen los ajustes; solo la admin los cambia', async () => {
    const laura = await loginAs(ctx.app, 'laura');
    const res = await laura.get('/api/settings');
    expect(res.body.settings).toMatchObject({
      pricePerHour: 10000,
      slotHours: 4,
    });
    // Solo se cobra por Mercado Pago: no hay datos de transferencia.
    expect(res.body.settings.alias).toBeUndefined();
    expect(res.body.settings.cbu).toBeUndefined();
    expect((await laura.patch('/api/settings').send({ pricePerHour: 1 })).status).toBe(403);
  });

  it('cambiar el precio o la duración cambia la agenda', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const res = await yanina.patch('/api/settings').send({ pricePerHour: 12000, slotHours: 2 });
    expect(res.status).toBe(200);
    const b3 = String(data.boxes[2]._id);
    const ag = await yanina.get('/api/agenda?from=2026-11-27&to=2026-11-27');
    const items = cell(ag.body, '2026-11-27', b3);
    expect(items).toHaveLength(6);
    expect(items[0].price).toBe(24000);
  });

  it('valida los ajustes', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    expect((await yanina.patch('/api/settings').send({ slotHours: 5 })).status).toBe(400);
    expect(
      (await yanina.patch('/api/settings').send({ openMin: H(18), closeMin: H(20) })).body.error.message,
    ).toBe('El horario de atención es más corto que un turno.');
    expect((await yanina.patch('/api/settings').send({ depositPct: 120 })).status).toBe(400);
    expect((await yanina.patch('/api/settings').send({ cbu: '123' })).status).toBe(400);
    expect((await yanina.patch('/api/settings').send({ termsVersion: 99 })).status).toBe(400);
  });

  it('cambiar los términos sube la versión (RN05)', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const same = await yanina.patch('/api/settings').send({ pricePerHour: 11000 });
    expect(same.body.settings.termsVersion).toBe(1);
    const res = await yanina.patch('/api/settings').send({ terms: 'Reglamento nuevo.' });
    expect(res.body.settings.termsVersion).toBe(2);
  });

  it('la admin crea, edita y desactiva boxes; el inquilino solo ve los activos', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const created = await yanina
      .post('/api/boxes')
      .send({ name: 'Box 4', desc: 'Nuevo', ideal: 'masajes y depilación' });
    expect(created.status).toBe(201);
    expect(created.body.box.ideal).toBe('masajes y depilación');
    expect(created.body.box.order).toBe(4);

    const off = await yanina.patch(`/api/boxes/${created.body.box.id}`).send({ active: false });
    expect(off.body.box.active).toBe(false);

    const laura = await loginAs(ctx.app, 'laura');
    expect((await laura.get('/api/boxes')).body.boxes).toHaveLength(3);
    expect((await yanina.get('/api/boxes')).body.boxes).toHaveLength(4);
    expect((await laura.post('/api/boxes').send({ name: 'X' })).status).toBe(403);
  });

  it('la admin le pone el precio a cada consultorio (y se valida)', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const url = `/api/boxes/${data.boxes[1]._id}`;
    expect((await yanina.get('/api/boxes')).body.boxes[1].pricePerHour).toBeNull();
    expect((await yanina.patch(url).send({ pricePerHour: 18000 })).body.box.pricePerHour).toBe(18000);
    expect((await yanina.patch(url).send({ pricePerHour: null })).body.error.message).toBe(
      'Poné el precio por hora del consultorio.',
    );
    expect((await yanina.patch(url).send({ pricePerHour: -1 })).status).toBe(400);
    expect((await yanina.patch(url).send({ pricePerHour: 1500.5 })).body.error.message).toBe(
      'El precio por hora del consultorio va sin centavos.',
    );
    expect((await yanina.patch(url).send({ pricePerHour: '18000' })).status).toBe(400);
    const created = await yanina.post('/api/boxes').send({ name: 'Box 4', pricePerHour: 12000 });
    expect(created.body.box.pricePerHour).toBe(12000);
    const laura = await loginAs(ctx.app, 'laura');
    expect((await laura.patch(url).send({ pricePerHour: 1 })).status).toBe(403);
  });

  it('no desactiva un consultorio con reservas por delante, ni el único que queda', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const off = (i) => yanina.patch(`/api/boxes/${data.boxes[i]._id}`).send({ active: false });
    const booked = await off(0);
    expect(booked.status).toBe(409);
    expect(booked.body.error.message).toMatch(/tiene 3 reservas por delante/);
    // Los demás datos se pueden cambiar igual
    const url = `/api/boxes/${data.boxes[0]._id}`;
    expect((await yanina.patch(url).send({ desc: 'Otra', active: true })).status).toBe(200);

    await Reservation.deleteMany({});
    expect((await off(0)).status).toBe(200);
    expect((await off(1)).status).toBe(200);
    const last = await off(2);
    expect(last.status).toBe(409);
    expect(last.body.error.message).toMatch(/único consultorio activo/);
    expect((await yanina.delete(`/api/boxes/${data.boxes[2]._id}`)).status).toBe(409); // tampoco se saca
  });

  it('no borra un consultorio con reservas, sí uno sin historia', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const used = await yanina.delete(`/api/boxes/${data.boxes[0]._id}`);
    expect(used.status).toBe(409);
    const created = await yanina.post('/api/boxes').send({ name: 'Box 4' });
    expect((await yanina.delete(`/api/boxes/${created.body.box.id}`)).status).toBe(204);
  });
});
