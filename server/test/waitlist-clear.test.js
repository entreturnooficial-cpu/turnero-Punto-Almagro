import { beforeEach, describe, expect, it } from 'vitest';
import { loginAs, makeApp, seed } from './helpers.js';
import { Box, User, WaitlistEntry } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;

describe('lista de espera: hace lo que dice el botón', () => {
  let ctx, data, laura, yanina, box;
  const DAY = '2026-12-10';
  const ask = (on, date = DAY) =>
    laura
      .post('/api/waitlist/toggle')
      .send({ boxId: box, date, start: H(8), end: H(12), ...(on !== undefined && { on }) });
  const block = (date = DAY) =>
    yanina.post('/api/agenda/blocks').send({ boxId: box, date, start: H(8), end: H(12) });
  const freed = () => ctx.mailer.to('laura@demo.com').filter((m) => /^¡Se liberó/.test(m.subject));
  beforeEach(async () => {
    ctx = makeApp();
    data = await seed();
    [laura, yanina] = [await loginAs(ctx.app, 'laura'), await loginAs(ctx.app, 'yanina')];
    box = String(data.boxes[1]._id);
    await WaitlistEntry.deleteMany({});
  });

  it('tocar «Avisame» dos veces la deja anotada, y «Salir» la saca; las páginas de antes siguen andando', async () => {
    await block();
    expect((await ask(true)).body.waiting).toBe(true);
    expect((await ask(true)).body.waiting).toBe(true);
    expect(await WaitlistEntry.countDocuments()).toBe(1);
    expect((await ask(false)).body.waiting).toBe(false);
    expect((await ask(false)).body.waiting).toBe(false);
    expect((await ask()).body.waiting).toBe(true);
    expect((await ask()).body.waiting).toBe(false);
  });

  it('si se liberó mientras miraba, se lo dice en vez de anotarla', async () => {
    const res = await ask(true);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/ya se liberó/);
    expect(await WaitlistEntry.countDocuments()).toBe(0);
  });

  it('no avisa de un día que todavía no se puede reservar, ni a una cuenta suspendida', async () => {
    await yanina.patch('/api/settings').send({ bookingWeeksAhead: 1 });
    const far = (await block('2026-12-17')).body.block;
    await ask(true, '2026-12-17');
    await yanina.delete(`/api/agenda/blocks/${far._id ?? far.id}`);
    expect(freed()).toHaveLength(0);
    expect(await WaitlistEntry.countDocuments()).toBe(1); // sigue anotada

    const near = (await block('2026-12-03')).body.block;
    await ask(true, '2026-12-03');
    await User.updateOne({ email: 'laura@demo.com' }, { status: 'suspendido' });
    await yanina.delete(`/api/agenda/blocks/${near._id ?? near.id}`);
    expect(freed()).toHaveLength(0);
  });

  it('lo que se liberó antes de tiempo se avisa cuando esa semana se habilita, una sola vez', async () => {
    await yanina.patch('/api/settings').send({ bookingWeeksAhead: 1 }); // hasta el domingo 6/12
    const far = (await block('2026-12-10')).body.block;
    await ask(true, '2026-12-10');
    await yanina.delete(`/api/agenda/blocks/${far._id ?? far.id}`);
    const daily = () => ctx.services.jobsService.notifyOpened();
    await daily();
    expect(freed()).toHaveLength(0);
    ctx.setNow(new Date('2026-11-30T12:00:00Z')); // el lunes siguiente ya entra
    await daily();
    await daily();
    expect(freed()).toHaveLength(1);
    expect(freed()[0].text).toMatch(/Jueves 10 de diciembre/);
  });

  it('de un consultorio que se desactivó, no avisa', async () => {
    const near = (await block()).body.block;
    await ask(true);
    await Box.updateOne({ _id: box }, { active: false });
    await yanina.delete(`/api/agenda/blocks/${near._id ?? near.id}`);
    await ctx.services.jobsService.notifyOpened();
    expect(freed()).toHaveLength(0);
  });
});
