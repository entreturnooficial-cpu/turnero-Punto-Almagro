import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginAs, makeApp, seed } from './helpers.js';
import { Settings, User } from '../src/DAO/mongo/models/index.js';
import { waNumber } from '../src/utils/whatsapp.util.js';

describe('el número para el link de WhatsApp', () => {
  it.each([
    '11 2345-6789',
    '1123456789',
    '011 2345-6789',
    '011 15 2345-6789',
    '15 2345-6789',
    '+54 9 11 2345-6789',
    '54 11 2345 6789',
    '0054 9 11 2345 6789',
    '+54 11 15-2345-6789',
    '(011) 2345-6789 (solo WhatsApp)',
  ])('%s es el mismo número', (text) => expect(waNumber(text)).toBe('5491123456789'));

  it('con otros códigos de área también le saca el 15', () => {
    expect(waNumber('0221 15 456-7890')).toBe('5492214567890');
    expect(waNumber('2954 15-12-3456')).toBe('5492954123456');
    expect(waNumber('351 456 7890')).toBe('5493514567890');
  });

  it.each([
    '',
    null,
    'hola',
    '2345-6789', // sin el código de área
    '11 2345-678',
    '11 2345-6789 / 11 9876-5432',
    '+1 415 555 2671',
    '+34 612 345 678',
    '+55 11 91234-5678',
  ])('«%s» no es un número de acá', (text) => expect(waNumber(text)).toBeNull());
});

describe('cómo hablar con la administradora', () => {
  let ctx;
  let yanina;
  beforeEach(async () => {
    ctx = makeApp();
    await seed();
    yanina = await loginAs(ctx.app, 'yanina');
  });
  const save = (patch) => yanina.patch('/api/settings').send(patch);
  const shown = async () => (await request(ctx.app).get('/api/public/branding')).body;
  const CONTACT = { whatsapp: '11 2345-6789', contactEmail: 'Yanina@Ejemplo.com ' };

  it('carga su WhatsApp como quiera, y cualquiera lo ve listo para el link', async () => {
    expect((await shown()).whatsapp).toBe('');
    // A ella le vuelve como lo escribió y también listo para el link: así prueba el que acaba de guardar.
    expect((await save({ whatsapp: ' 11 2345-6789 ' })).body.settings).toMatchObject({
      whatsapp: '11 2345-6789',
      whatsappLink: '5491123456789',
    });
    expect((await shown()).whatsapp).toBe('5491123456789');
    // Cambiar el color o el logo devuelve cómo queda todo: con el número.
    expect((await yanina.patch('/api/branding').send({ color: '#1E3A5F' })).body.whatsapp).toBe(
      '5491123456789',
    );
    expect((await save({ whatsapp: '' })).status).toBe(200);
    expect((await shown()).whatsapp).toBe('');
  });

  it('su mail no se muestra: lo ve solo ella', async () => {
    expect((await save(CONTACT)).body.settings.contactEmail).toBe('yanina@ejemplo.com');
    expect(JSON.stringify(await shown())).not.toContain('yanina@');
    const mine = async (who) => (await (await loginAs(ctx.app, who)).get('/api/settings')).body.settings;
    // Tampoco el WhatsApp como lo escribió, que puede traer una aclaración.
    for (const key of ['contactEmail', 'whatsapp', 'whatsappLink'])
      expect(await mine('laura')).not.toHaveProperty(key);
    expect((await mine('yanina')).contactEmail).toBe('yanina@ejemplo.com');
  });

  it.each([
    [
      { whatsapp: '2345-6789' },
      'Revisá el WhatsApp: escribilo con el código de área, por ejemplo 11 2345-6789.',
    ],
    [
      { whatsapp: 'El del consultorio, el que termina en 6789 (Yani)' },
      'En el WhatsApp va solo el número, por ejemplo 11 2345-6789.',
    ],
    [{ contactEmail: 'yanina@ejemplo' }, 'Revisá el mail donde te llegan las respuestas: parece incompleto.'],
  ])('%o no se guarda, y dice por qué', async (patch, message) => {
    const res = await save(patch);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe(message);
  });

  it('contestar un mail le llega a ella, y el WhatsApp ya dice quién es y de qué mail habla', async () => {
    await save(CONTACT);
    const laura = await User.findOneAndUpdate({ email: 'laura@demo.com' }, { name: 'Laura & Cía' });
    await ctx.services.notifier.notify(laura._id, 'Reserva confirmada · Mar 1/12', 'Texto');
    const { reply } = ctx.mailer.to('laura@demo.com').at(-1);
    expect(reply.email).toBe('yanina@ejemplo.com');
    const link = new URL(reply.whatsapp);
    expect(link.origin + link.pathname).toBe('https://wa.me/5491123456789');
    expect(link.searchParams.get('text')).toBe(
      'Hola, soy Laura & Cía. Te escribo por el mail «Reserva confirmada · Mar 1/12».',
    );
  });

  it('el mail que trae el link para entrar a una cuenta no se contesta: la respuesta lo llevaría citado', async () => {
    await save(CONTACT);
    const last = async () => {
      await request(ctx.app).post('/api/auth/forgot').send({ email: 'laura@demo.com' });
      return ctx.mailer.to('laura@demo.com').at(-1);
    };
    const { text, reply } = await last();
    expect(text).toMatch(/[?&]token=/);
    expect(reply).toEqual({
      email: '',
      whatsapp: expect.stringMatching(/^https:\/\/wa\.me\/5491123456789\?/),
    });
    await save({ whatsapp: '' });
    expect(await last()).not.toHaveProperty('reply');
  });

  it('a la administradora no le ofrece escribirse a ella misma', async () => {
    await save(CONTACT);
    await ctx.services.notifier.notifyAdmins('Nueva reserva', 'Texto');
    const admin = await User.findOne({ email: 'yanina@demo.com' });
    await ctx.services.notifier.notify(admin, 'Cambiaste tu contraseña', 'Texto');
    const mails = ctx.mailer.to('yanina@demo.com');
    expect(mails).toHaveLength(2);
    for (const mail of mails) expect(mail).not.toHaveProperty('reply');
  });

  it('sin nada cargado los mails salen como siempre, también en una base de antes', async () => {
    await Settings.updateOne({ key: 'main' }, { $unset: { whatsapp: 1, contactEmail: 1 } });
    const laura = await User.findOne({ email: 'laura@demo.com' });
    await ctx.services.notifier.notify(laura, 'Hola', 'Texto');
    expect(ctx.mailer.to('laura@demo.com').at(-1)).not.toHaveProperty('reply');
    expect((await yanina.get('/api/settings')).body.settings).toMatchObject({
      whatsapp: '',
      contactEmail: '',
    });
  });
});
