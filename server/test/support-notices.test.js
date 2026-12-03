import { describe, it, expect, beforeEach } from 'vitest';
import { makeApp, seed, loginAs } from './helpers.js';
import { User } from '../src/DAO/mongo/models/index.js';

/*
 * Cuenta de soporte de Entreturno: es de administración, pero los avisos de la administración le llegan
 * solo a la dueña. Si la de soporte es la única administradora (todavía no se creó la de la dueña),
 * le llegan a ella, así no se pierde ninguno.
 */
describe('avisos de la administración y cuenta de soporte', () => {
  let ctx;
  beforeEach(async () => {
    ctx = makeApp();
    await seed();
    await User.create({
      role: 'admin',
      support: true,
      status: 'aprobado',
      name: 'Soporte Entreturno',
      email: 'soporte@demo.com',
      emailVerified: true,
      passwordHash: 'x',
    });
  });

  it('con la dueña creada, el aviso le llega solo a ella', async () => {
    await ctx.services.notifier.notifyAdmins('Nueva solicitud de acceso: Paula', 'texto');
    expect(ctx.mailer.to('yanina@demo.com').map((m) => m.subject)).toEqual([
      'Nueva solicitud de acceso: Paula',
    ]);
    expect(ctx.mailer.to('soporte@demo.com')).toHaveLength(0);
  });

  it('si soporte es la única administradora, le llega a soporte', async () => {
    await User.deleteMany({ role: 'admin', support: { $ne: true } });
    await ctx.services.notifier.notifyAdmins('Cancelación: Laura', 'texto');
    expect(ctx.mailer.to('soporte@demo.com').map((m) => m.subject)).toEqual(['Cancelación: Laura']);
  });

  it('una cuenta sin la marca (las viejas) recibe los avisos como siempre', async () => {
    await User.updateOne({ email: 'soporte@demo.com' }, { $unset: { support: 1 } });
    await ctx.services.notifier.notifyAdmins('Saldo pagado: Martín', 'texto');
    expect(ctx.mailer.to('yanina@demo.com')).toHaveLength(1);
    expect(ctx.mailer.to('soporte@demo.com')).toHaveLength(1);
  });

  it('la página sabe que la cuenta es de soporte (para mostrar «Soporte»)', async () => {
    const me = await (await loginAs(ctx.app, 'yanina')).get('/api/auth/me');
    expect(me.body.user.support).toBe(false);
  });
});
