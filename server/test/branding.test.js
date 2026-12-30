import QRCode from 'qrcode';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginAs, makeApp, seed } from './helpers.js';

// Un PNG de 300 × 100: con el encabezado alcanza para saber cuánto mide.
const PNG = Buffer.alloc(200, 1);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(PNG);
PNG.writeUInt32BE(300, 16);
PNG.writeUInt32BE(100, 20);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200_000, 7)]);
const VERSION = /^[0-9a-f]{8}$/;

describe('cómo se ve la página', () => {
  let ctx;
  let yanina;
  let laura;
  beforeEach(async () => {
    ctx = makeApp({ PUBLIC_API_URL: 'https://api.ejemplo.com' });
    await seed();
    yanina = await loginAs(ctx.app, 'yanina');
    laura = await loginAs(ctx.app, 'laura');
  });
  const anyone = (path) => request(ctx.app).get(`/api/public${path}`);
  const send = (kind, file, who = yanina) => who.post(`/api/branding/${kind}`).attach('file', file, 'x');

  it('de fábrica no tiene nada propio', async () => {
    expect((await anyone('/branding')).body).toEqual({
      url: 'http://localhost:5173',
      color: '',
      logo: null,
      cover: '',
    });
    for (const kind of ['logo', 'cover']) expect((await anyone(`/${kind}`)).status).toBe(404);
  });

  it('el color se cambia y se vuelve al de siempre', async () => {
    const color = (value) => yanina.patch('/api/branding').send({ color: value });
    expect((await color('#1E3A5F')).body.color).toBe('#1E3A5F');
    expect((await anyone('/branding')).body.color).toBe('#1E3A5F');
    expect((await color('rojo')).body.error.message).toBe('Ese color no es válido.');
    expect((await color('')).body.color).toBe('');
  });

  it('el logo lo ve cualquiera y va en los mails; al sacarlo vuelve el de siempre', async () => {
    const { logo } = (await send('logo', PNG)).body;
    expect(logo).toEqual({ version: expect.stringMatching(VERSION), width: 300, height: 100 });
    const image = await anyone(`/logo?v=${logo.version}`);
    expect(image.headers).toMatchObject({
      'content-type': 'image/png',
      'cross-origin-resource-policy': 'cross-origin', // la muestra la página de Gmail o la de Outlook
    });
    expect(image.body.equals(PNG)).toBe(true);

    const mail = async () => {
      ctx.mailer.sent.length = 0;
      await ctx.services.notifier.notifyAdmins('Hola', 'Texto');
      return ctx.mailer.sent[0];
    };
    expect((await mail()).logo).toEqual({
      src: `https://api.ejemplo.com/api/public/logo?v=${logo.version}`,
      width: 300,
      height: 100,
    });
    expect((await yanina.delete('/api/branding/logo')).body.logo).toBeNull();
    expect(await mail()).not.toHaveProperty('logo');
  });

  it('el logo tiene que ser JPG o PNG, y la foto, una imagen', async () => {
    const webp = Buffer.concat([Buffer.from('RIFF0000WEBPVP8 '), Buffer.alloc(50)]);
    const text = Buffer.from('esto no es una imagen');
    expect((await send('logo', webp)).body.error.message).toBe('El logo tiene que ser JPG o PNG.');
    expect((await send('logo', text)).status).toBe(400);
    expect((await send('cover', webp)).status).toBe(200);
    expect((await send('cover', text)).status).toBe(400);
    expect((await yanina.post('/api/branding/cover')).status).toBe(400);
  });

  it('la foto de la entrada se cambia y se saca', async () => {
    const first = (await send('cover', JPG)).body.cover;
    expect(first).toMatch(VERSION);
    const photo = await anyone('/cover');
    expect(photo.headers['content-type']).toBe('image/jpeg');
    expect(photo.body.equals(JPG)).toBe(true);
    expect((await send('cover', JPG)).body.cover).not.toBe(first);
    expect((await yanina.delete('/api/branding/cover')).body.cover).toBe('');
    expect((await anyone('/cover')).status).toBe(404);
  });

  it('el código QR abre la página y es una imagen grande', async () => {
    const res = await yanina.get('/api/branding/qr.png');
    expect([res.status, res.type]).toEqual([200, 'image/png']);
    expect([res.body.readUInt32BE(16), res.body.readUInt32BE(20)]).toEqual([1200, 1200]);
    const options = { type: 'png', width: 1200, margin: 4, errorCorrectionLevel: 'M' };
    expect(res.body.equals(await QRCode.toBuffer(ctx.env.CLIENT_URL, options))).toBe(true);
  });

  it('todo eso lo maneja solo la administradora, y dónde está guardado no sale en los ajustes', async () => {
    await send('logo', PNG);
    expect((await laura.patch('/api/branding').send({ color: '' })).status).toBe(403);
    expect((await send('logo', PNG, laura)).status).toBe(403);
    expect((await laura.delete('/api/branding/logo')).status).toBe(403);
    expect((await laura.get('/api/branding/qr.png')).status).toBe(403);
    expect((await request(ctx.app).get('/api/branding/qr.png')).status).toBe(401);
    expect((await laura.get('/api/settings')).body.settings).not.toHaveProperty('branding');
  });

  it('la página puede mostrar las fotos aunque la API esté en otra dirección del mismo dominio', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site');
  });
});
