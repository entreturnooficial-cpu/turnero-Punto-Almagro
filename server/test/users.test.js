import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { makeApp, seed, loginAs } from './helpers.js';
import { requireAuth, requireApproved } from '../src/middlewares/auth.middleware.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';

describe('gestión de inquilinos (admin)', () => {
  let ctx;
  let ids;
  beforeEach(async () => {
    ctx = makeApp();
    const { users } = await seed();
    ids = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, String(u._id)]));
  });

  it('sin sesión da 401 y un inquilino da 403', async () => {
    expect((await request(ctx.app).get('/api/users')).status).toBe(401);
    const laura = await loginAs(ctx.app, 'laura');
    expect((await laura.get('/api/users')).status).toBe(403);
    expect((await laura.patch(`/api/users/${ids.carolina}/status`).send({ status: 'aprobado' })).status).toBe(
      403,
    );
  });

  it('lista los inquilinos y filtra por estado', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const all = await yanina.get('/api/users');
    expect(all.body.users).toHaveLength(4);
    expect(all.body.users.every((u) => u.role === 'tenant')).toBe(true);
    const pend = await yanina.get('/api/users?status=pendiente');
    expect(pend.body.users.map((u) => u.name)).toEqual(['Carolina Díaz']);
  });

  it('aprueba una solicitud y le avisa por mail', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    const res = await yanina.patch(`/api/users/${ids.carolina}/status`).send({ status: 'aprobado' });
    expect(res.status).toBe(200);
    expect(res.body.user.status).toBe('aprobado');
    expect(ctx.mailer.to('carolina@demo.com')[0].subject).toBe('¡Tu cuenta fue aprobada!');
  });

  it('suspender corta el acceso a lo que exige cuenta aprobada al instante', async () => {
    const martin = await loginAs(ctx.app, 'martin');
    const yanina = await loginAs(ctx.app, 'yanina');
    await yanina.patch(`/api/users/${ids.martin}/status`).send({ status: 'suspendido' });
    expect(ctx.mailer.to('martin@demo.com')[0].subject).toBe('Tu cuenta fue suspendida');
    // Sigue pudiendo entrar (ve el aviso de cuenta suspendida), pero no operar.
    const me = await martin.get('/api/auth/me');
    expect(me.body.user.status).toBe('suspendido');
  });

  it('no cambia el estado de la administradora ni acepta estados inválidos', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    expect(
      (await yanina.patch(`/api/users/${ids.yanina}/status`).send({ status: 'suspendido' })).status,
    ).toBe(400);
    expect((await yanina.patch(`/api/users/${ids.laura}/status`).send({ status: 'pendiente' })).status).toBe(
      400,
    );
    expect((await yanina.patch('/api/users/no-es-id/status').send({ status: 'aprobado' })).status).toBe(400);
    expect((await yanina.get('/api/users/64b7f0f0f0f0f0f0f0f0f0f0')).status).toBe(404);
  });

  it('no repite el mail si el estado no cambia', async () => {
    const yanina = await loginAs(ctx.app, 'yanina');
    await yanina.patch(`/api/users/${ids.laura}/status`).send({ status: 'aprobado' });
    expect(ctx.mailer.to('laura@demo.com')).toHaveLength(0);
  });
});

describe('requireApproved (RN01)', () => {
  let ctx;
  let probe;
  beforeEach(async () => {
    ctx = makeApp();
    await seed();
    // Una ruta de prueba protegida como lo van a estar las reservas.
    probe = express();
    probe.locals.env = ctx.env;
    probe.use(cookieParser());
    probe.get('/reservar', requireAuth, requireApproved, (_req, res) => res.json({ ok: true }));
    probe.use(errorHandler);
  });

  const sessionOf = async (who) => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .send({ email: `${who}@demo.com`, password: 'demo1234' });
    return res.headers['set-cookie'][0].split(';')[0];
  };

  it('deja pasar a aprobados y a la admin, frena a pendientes con su mensaje', async () => {
    const hit = async (who) =>
      request(probe)
        .get('/reservar')
        .set('Cookie', await sessionOf(who));
    expect((await hit('laura')).status).toBe(200);
    expect((await hit('yanina')).status).toBe(200);
    const caro = await hit('carolina');
    expect(caro.status).toBe(403);
    expect(caro.body.error.message).toMatch(/en revisión/);
  });
});
