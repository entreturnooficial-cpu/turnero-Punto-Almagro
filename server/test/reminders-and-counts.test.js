import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { EmailLog, Notification, Reservation, User } from '../src/DAO/mongo/models/index.js';

const H = (h) => h * 60;
const at = (day, time) => new Date(`2026-${day}T${time}:00-03:00`);

describe('recordatorios y cuentas de las profesionales', () => {
  let ctx;
  let users;
  let boxes;
  let yanina;
  beforeEach(async () => {
    ctx = makeApp();
    ({ users, boxes } = await seed());
    yanina = await loginAs(ctx.app, 'yanina');
  });
  const turn = (over = {}) => ({
    tenant: users.laura._id,
    box: boxes[0]._id,
    date: '2026-11-26',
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
  /** El servicio de mails deja de andar para esas direcciones (todas, si no se dice ninguna). */
  const breakMail = (...only) => {
    const { send } = ctx.mailer;
    ctx.mailer.send = async (mail) =>
      !only.length || only.includes(mail.to)
        ? { provider: 'consola', ok: false, error: 'no anda' }
        : send(mail);
    return () => (ctx.mailer.send = send);
  };
  const remind = async () => (await yanina.post('/api/stats/reminders')).body;

  it('el recordatorio que no salió no queda como enviado: se puede mandar de nuevo', async () => {
    await Reservation.create([turn(), turn({ tenant: users.martin._id, box: boxes[1]._id })]);
    const fix = breakMail();
    expect(await remind()).toEqual({ sent: 0, failed: 2 });
    expect(await remind()).toEqual({ sent: 0, failed: 2 });
    expect(await Reservation.countDocuments({ date: '2026-11-26', reminderSentAt: { $ne: null } })).toBe(0);
    fix();
    expect(await remind()).toEqual({ sent: 2, failed: 0 });
    expect(await remind()).toEqual({ sent: 0, failed: 0 }); // los que ya salieron no se repiten
    const subjects = ctx.mailer.to('laura@demo.com').map((m) => m.subject);
    expect(subjects).toEqual([expect.stringMatching(/^Recordatorio: mañana tenés turno · Jue 26\/11, /)]);
    // Los intentos quedan registrados, pero en la campanita el aviso está una sola vez.
    expect(await EmailLog.countDocuments({ to: 'laura@demo.com', status: 'error' })).toBe(2);
    expect(await Notification.countDocuments({ user: users.laura._id })).toBe(1);
  });

  it('si uno solo no salió, se repite ese solo', async () => {
    await Reservation.create([turn(), turn({ tenant: users.martin._id, box: boxes[1]._id })]);
    const fix = breakMail('martin@demo.com');
    expect(await remind()).toEqual({ sent: 1, failed: 1 });
    fix();
    expect(await remind()).toEqual({ sent: 1, failed: 0 });
    expect(ctx.mailer.to('laura@demo.com')).toHaveLength(1);
    expect(ctx.mailer.to('martin@demo.com')).toHaveLength(1);
  });

  it('al aprobar o suspender una cuenta se sabe si el mail salió', async () => {
    const set = async (who, status) =>
      (await yanina.patch(`/api/users/${users[who]._id}/status`).send({ status })).body;
    expect(await set('carolina', 'aprobado')).toMatchObject({ user: { status: 'aprobado' }, mailed: true });
    breakMail();
    expect(await set('carolina', 'suspendido')).toMatchObject({
      user: { status: 'suspendido' },
      mailed: false,
    });
    expect((await User.findById(users.carolina._id)).status).toBe('suspendido');
  });

  it('las horas usadas son las de los turnos que ya terminaron', async () => {
    const hours = async () => (await yanina.get(`/api/users/${users.laura._id}/summary`)).body.hours;
    await Reservation.deleteMany({});
    await Reservation.create([
      turn({ date: '2026-11-24' }),
      turn({ date: '2026-11-25', start: H(8), end: H(10) }),
      turn({ date: '2026-11-26' }),
      turn({ date: '2026-11-23', status: 'cancelada' }),
    ]);
    ctx.setNow(at('11-25', '09:00')); // el de hoy está en curso
    expect(await hours()).toBe(4);
    ctx.setNow(at('11-25', '10:30'));
    expect(await hours()).toBe(6);
    ctx.setNow(at('11-26', '13:00'));
    expect(await hours()).toBe(10);
  });

  it('cada profesional viene con sus reservas por delante, sin tope', async () => {
    await Reservation.deleteMany({});
    // Más de quinientas de otra persona antes que la de ella: la lista que usaba la página se cortaba ahí.
    await Reservation.insertMany([
      ...Array.from({ length: 510 }, () => turn({ tenant: users.martin._id, status: 'vencida', paid: 0 })),
      turn({ date: '2026-12-10' }),
      turn({ date: '2026-11-25', start: H(8), end: H(12) }), // en curso
      turn({ date: '2026-11-25', start: H(6), end: H(8) }), // hoy, pero ya terminó
      turn({ date: '2026-12-11', status: 'pendiente_pago', holdUntil: at('11-25', '10:10') }),
      turn({ date: '2026-12-11', status: 'pendiente_pago', holdUntil: at('11-25', '09:50') }), // se le pasó el plazo
      turn({ date: '2026-12-12', status: 'cancelada' }),
    ]);
    const list = (await yanina.get('/api/users')).body.users;
    const count = (email) => list.find((u) => u.email === email).activeReservations;
    expect(count('laura@demo.com')).toBe(3);
    expect(count('martin@demo.com')).toBe(0);
  });
});
