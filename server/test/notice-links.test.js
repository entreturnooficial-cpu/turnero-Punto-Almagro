import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loginAs, makeApp, seed } from './helpers.js';
import { EmailLog, Notification } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;
const DAY = '2026-12-03';

describe('los avisos de la campanita llevan a donde el botón del mail', () => {
  let ctx, data, laura, yanina;
  beforeEach(async () => {
    ctx = makeApp();
    data = await seed();
    [laura, yanina] = [await loginAs(ctx.app, 'laura'), await loginAs(ctx.app, 'yanina')];
    await Notification.deleteMany({});
    ctx.mailer.sent.length = 0;
  });

  const inbox = async (who) => (await who.get('/api/notifications')).body.notifications;
  /** Laura reserva ese día de 8 a 12 y lo paga. Devuelve el identificador de la reserva. */
  async function book() {
    const boxId = String(data.boxes[1]._id);
    const turn = { boxId, dates: [DAY], start: H(8), end: H(12), payType: 'total' };
    const { body } = await laura.post('/api/bookings').send({ ...turn, acceptTerms: true, termsVersion: 1 });
    await laura.post(`/api/payments/simulated/${body.checkout.id}`).send({ approve: true });
    return body.reservations[0].id;
  }

  it('el de una reserva, a ese turno: a ella en Mis reservas; a la administradora, en la agenda de ese día', async () => {
    const id = await book();
    const mine = { label: 'Ver el turno', path: `/mis-reservas?turno=${id}` };
    const hers = { label: 'Ver en la agenda', path: `/admin/agenda?dia=${DAY}&turno=${id}` };
    expect(await inbox(laura)).toMatchObject([
      { text: 'Reserva confirmada · Jue 3/12, 8 a 12 h', link: mine },
    ]);
    expect((await inbox(yanina))[0]).toMatchObject({
      text: expect.stringMatching(/^Nueva reserva/),
      link: hers,
    });
    expect(ctx.mailer.to('laura@demo.com')[0].look.button).toEqual(mine); // el mismo del mail

    await laura.post(`/api/bookings/${id}/cancel`);
    const [cancelled] = (await inbox(laura)).filter((n) => /^Reserva cancelada/.test(n.text));
    expect(cancelled.link).toEqual(mine);
    const [told] = (await inbox(yanina)).filter((n) => /^Cancelación/.test(n.text));
    expect(told.link).toEqual(hers);
  });

  it('si el botón trae la dirección entera se guarda la pantalla, sin el sitio', async () => {
    const id = await book();
    const to = { boxId: String(data.boxes[2]._id), date: DAY, start: H(8), end: H(12) };
    expect((await yanina.post(`/api/bookings/${id}/reschedule`).send(to)).status).toBe(200);
    const [notice] = (await inbox(laura)).filter((n) => /^Te cambiamos de consultorio/.test(n.text));
    expect(notice.link).toEqual({ label: 'Responder', path: `/mis-reservas?turno=${id}` });
    expect(ctx.mailer.to('laura@demo.com').at(-1).text).toContain(
      `\nhttp://localhost:5173/mis-reservas?turno=${id}\n`,
    );
  });

  it('los links con la llave de una cuenta no quedan guardados en ningún lado', async () => {
    const api = request(ctx.app);
    const email = 'paula@ejemplo.com';
    const { privacy } = (await api.get('/api/public/signup')).body;
    const asked = await api.post('/api/auth/register').send({
      name: 'Paula Herrera',
      email,
      password: 'claveSegura1',
      phone: '11 5555-9999',
      profession: 'Psicóloga',
      cuit: '20-12345678-6',
      ivaCondition: 'monotributo',
      acceptPrivacy: true,
      privacyVersion: privacy.version,
    });
    expect(asked.status).toBe(201);
    await api.post('/api/auth/forgot').send({ email });

    const sent = ctx.mailer.to(email);
    expect(sent.map((m) => m.subject)).toEqual(['Confirmá tu mail', 'Restablecé tu contraseña']);
    for (const m of sent) expect(m.look.button.url).toMatch(/\?token=[\w-]{20,}$/); // en el mail sí va
    const notices = await Notification.find().lean();
    expect(notices.map((n) => n.text)).toEqual(['Confirmá tu mail', 'Restablecé tu contraseña']);
    for (const n of notices) expect(n).not.toHaveProperty('link');
    expect(JSON.stringify([notices, await EmailLog.find().lean()])).not.toMatch(/token=[\w-]/);
  });

  it('un botón a otra página tampoco queda, y sin botón no hay link', async () => {
    const notify = (subject, button) =>
      ctx.services.notifier.notify(data.users.laura, subject, 'Texto.', { tag: 'Aviso', button });
    await notify('De otra página', { label: 'Entrar', url: 'https://otra.example/mis-reservas' });
    await notify('Parece de acá', { label: 'Entrar', path: '//otra.example/mis-reservas' });
    await notify('Sin botón');
    await ctx.services.notifier.notify(data.users.laura, 'Sin diseño', 'Texto.');
    const list = await inbox(laura);
    expect(list).toHaveLength(4);
    for (const n of list) expect(n).not.toHaveProperty('link');
  });

  it('los avisos de antes, que no tienen link, se siguen viendo', async () => {
    const old = { user: data.users.laura._id, text: 'Reserva confirmada · Mar 24/11', read: false };
    await Notification.collection.insertOne({ ...old, createdAt: new Date() });
    const [notice] = await inbox(laura);
    expect(notice).toMatchObject({ text: 'Reserva confirmada · Mar 24/11', read: false });
    expect(notice).not.toHaveProperty('link');
  });
});
