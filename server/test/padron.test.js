import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { makeApp, agent, seed, loginAs } from './helpers.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { User } from '../src/DAO/mongo/models/index.js';

// Todo inventado: las CUIT solo tienen bien el dígito verificador y los domicilios no existen.
const PAULA = '20123456786';
const SIN_PADRON = '27123456780';
const ENTRETURNO = '20111111112'; // quien consulta: el titular del certificado
const FISCAL = {
  tipoDomicilio: 'FISCAL',
  direccion: 'AV SIEMPRE VIVA 742 Piso:3 Dpto:B',
  localidad: 'CIUDAD AUTONOMA BUENOS AIRES',
  codigoPostal: '1414',
  descripcionProvincia: 'CIUDAD AUTONOMA BUENOS AIRES',
  idProvincia: '0',
};
const LEGAL = {
  tipoDomicilio: 'LEGAL/REAL',
  direccion: 'CALLE FALSA 123',
  localidad: 'QUILMES',
  codigoPostal: '1878',
  descripcionProvincia: 'BUENOS AIRES',
};
const DOMICILIO = 'AV SIEMPRE VIVA 742 Piso:3 Dpto:B, CIUDAD AUTONOMA BUENOS AIRES, CP 1414';
const PRUEBA = { ARCA_MODE: 'prueba', ARCA_TEST_CUIT: ENTRETURNO, ARCA_TEST_POINT_OF_SALE: '3' };

/** El ARCA de mentira con Paula en el padrón; firma con el TRA en base64 para que sepa de qué servicio es. */
function conArca(env = PRUEBA) {
  const sim = crearArcaSimulado({
    puntosDeVenta: [3],
    padron: { [PAULA]: { apellido: 'HERRERA', nombre: 'PAULA', domicilios: [LEGAL, FISCAL] } },
  });
  const cuerpos = [];
  const fetchFn = (url, init) => {
    cuerpos.push(String(init.body));
    return sim.fetchFn(url, init);
  };
  const ctx = makeApp(env, { arca: { fetchFn, firmar: (_, tra) => Buffer.from(tra).toString('base64') } });
  return { ...ctx, sim, cuerpos };
}

describe('padrón de ARCA: el domicilio fiscal se completa solo', () => {
  beforeEach(() => seed());

  it('«Traer de ARCA» trae el nombre y el domicilio fiscal, con un ticket aparte del de factura', async () => {
    const t = conArca();
    const yanina = await loginAs(t.app, 'yanina');
    const r = await yanina.post('/api/invoices/padron').send({ cuit: '20-12345678-6' });
    expect(r.status).toBe(200);
    // El fiscal, aunque ARCA mande primero el legal.
    expect(r.body).toEqual({ ok: true, found: true, name: 'HERRERA PAULA', address: DOMICILIO });
    const pedido = t.cuerpos.find((c) => c.includes('getPersona'));
    expect(pedido).toContain(`<cuitRepresentada>${ENTRETURNO}</cuitRepresentada>`);
    expect(pedido).toContain(`<idPersona>${PAULA}</idPersona>`);

    // La segunda consulta reusa el ticket del padrón, y el de factura se pide aparte.
    await yanina.post('/api/invoices/padron').send({ cuit: PAULA });
    expect(t.sim.logins).toEqual(['ws_sr_padron_a13']);
    expect((await yanina.post('/api/invoices/test')).body.ok).toBe(true);
    expect(t.sim.logins).toEqual(['ws_sr_padron_a13', 'wsfe']);

    expect((await yanina.post('/api/invoices/padron').send({ cuit: SIN_PADRON })).body).toEqual({
      ok: true,
      found: false,
    });
  });

  it('solo la administradora consulta, con una CUIT válida', async () => {
    const t = conArca();
    const laura = await loginAs(t.app, 'laura');
    expect((await laura.post('/api/invoices/padron').send({ cuit: PAULA })).status).toBe(403);
    expect((await request(t.app).post('/api/invoices/padron').send({ cuit: PAULA })).status).toBe(401);
    const yanina = await loginAs(t.app, 'yanina');
    const mal = await yanina.post('/api/invoices/padron').send({ cuit: '20-12345678-0' });
    expect(mal.status).toBe(400);
    expect(t.sim.pedidos).toEqual([]);
  });

  it('si el padrón no está autorizado para el certificado, o ARCA está apagado, lo dice', async () => {
    const t = conArca();
    t.sim.fallar('loginCms', 'no-autorizado');
    const yanina = await loginAs(t.app, 'yanina');
    expect((await yanina.post('/api/invoices/padron').send({ cuit: PAULA })).body).toEqual({
      ok: false,
      error: { codigo: 'sin_autorizacion', mensaje: expect.stringContaining('ws_sr_padron_a13') },
    });

    const apagado = conArca({});
    const admin = await loginAs(apagado.app, 'yanina');
    const r = await admin.post('/api/invoices/padron').send({ cuit: PAULA });
    expect(r.body).toMatchObject({ ok: false, error: { codigo: 'apagado' } });
    expect(apagado.sim.pedidos).toEqual([]);
  });

  it('al confirmar el mail, el domicilio fiscal de la profesional se trae de ARCA', async () => {
    const t = conArca();
    const info = (await request(t.app).get('/api/public/signup')).body;
    const a = agent(t.app);
    const alta = await a.post('/api/auth/register').send({
      name: 'Paula Herrera',
      email: 'paula@ejemplo.com',
      password: 'claveSegura1',
      phone: '11 5555-9999',
      profession: 'Psicóloga',
      category: info.categories[0].id,
      cuit: PAULA,
      ivaCondition: 'monotributo',
      acceptPrivacy: true,
      privacyVersion: info.privacy.version,
    });
    expect(alta.status).toBe(201);
    // Antes de confirmar el mail no se le pregunta nada a ARCA.
    expect(t.sim.pedidos).toEqual([]);
    const [mail] = t.mailer.to('paula@ejemplo.com');
    const token = new URL(mail.text.match(/https?:\S+/)[0]).searchParams.get('token');
    expect((await a.post('/api/auth/confirm').send({ token })).status).toBe(200);
    await vi.waitFor(async () =>
      expect((await User.findOne({ email: 'paula@ejemplo.com' })).address).toBe(DOMICILIO),
    );
  });

  it('no lo completa si el nombre no se parece, si es consumidora final o si ya tiene domicilio', async () => {
    const t = conArca();
    const fill = async () =>
      t.services.invoicesService.fillAddressFromArca(await User.findOne({ email: 'laura@demo.com' }));
    const laura = (patch) => User.updateOne({ email: 'laura@demo.com' }, { $set: patch });

    // La CUIT es de otra persona: ARCA dice HERRERA PAULA y la cuenta es de Laura Gómez.
    await laura({ cuit: PAULA, address: '', ivaCondition: 'monotributo' });
    expect(await fill()).toBe(false);
    expect(t.sim.cuantos('getPersona')).toBe(1);

    // A una consumidora final no le hace falta: ni se consulta.
    await laura({ name: 'Paula Herrera', ivaCondition: 'consumidor_final' });
    expect(await fill()).toBe(false);
    // Si ya tiene un domicilio cargado, no se pisa.
    await laura({ ivaCondition: 'monotributo', address: 'Calle 1, CABA' });
    expect(await fill()).toBe(false);
    expect(t.sim.cuantos('getPersona')).toBe(1);

    await laura({ address: '' });
    expect(await fill()).toBe(true);
    expect((await User.findOne({ email: 'laura@demo.com' })).address).toBe(DOMICILIO);
  });
});
