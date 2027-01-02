import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { makeApp, agent, seed, loginAs, FIXED_NOW } from './helpers.js';
import { crearArcaSimulado } from './support/arca-simulado.js';
import { Box, Invoice, Reservation, Settings, User } from '../src/DAO/mongo/models/index.js';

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

  it('al aprobar la cuenta, el domicilio fiscal de la profesional se trae de ARCA', async () => {
    const t = conArca();
    const info = (await request(t.app).get('/api/public/signup')).body;
    const a = agent(t.app);
    const alta = await a.post('/api/auth/register').send({
      name: 'Paula Herrera',
      email: 'paula@ejemplo.com',
      password: 'claveSegura1',
      phone: '11 5555-9999',
      profession: 'Psicóloga',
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
    // Tampoco al confirmarlo: una cuenta sin aprobar no puede ver el domicilio de nadie.
    const paula = await User.findOne({ email: 'paula@ejemplo.com' });
    expect(await t.services.invoicesService.fillAddressFromArca(paula)).toBe(false);
    expect(t.sim.pedidos).toEqual([]);
    const yanina = await loginAs(t.app, 'yanina');
    await yanina.patch(`/api/users/${paula.id}/status`).send({ status: 'aprobado' });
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

    // Con el nombre solo no alcanza: tiene que coincidir también el apellido.
    await laura({ name: 'Paula Cualquiera' });
    expect(await fill()).toBe(false);
    expect(t.sim.cuantos('getPersona')).toBe(2);

    // A una consumidora final no le hace falta: ni se consulta.
    await laura({ name: 'Paula Herrera', ivaCondition: 'consumidor_final' });
    expect(await fill()).toBe(false);
    // Si ya tiene un domicilio cargado, no se pisa.
    await laura({ ivaCondition: 'monotributo', address: 'Calle 1, CABA' });
    expect(await fill()).toBe(false);
    expect(t.sim.cuantos('getPersona')).toBe(2);

    await laura({ address: '' });
    expect(await fill()).toBe(true);
    expect((await User.findOne({ email: 'laura@demo.com' })).address).toBe(DOMICILIO);
  });
});

describe('la factura sale con el nombre que tiene ARCA', () => {
  beforeEach(() => seed());

  /** Octubre de 2026 (el mes pasado para el reloj de las pruebas): un turno cobrado de Laura y uno de Martín. */
  async function conTurnos() {
    await Settings.updateOne(
      {},
      {
        $set: {
          'billing.businessName': 'Consultorio Prueba',
          'billing.address': 'Calle 123',
        },
      },
    );
    const box = await Box.findOne();
    const laura = await User.findOne({ email: 'laura@demo.com' });
    const martin = await User.findOne({ email: 'martin@demo.com' });
    for (const u of [laura, martin])
      await Reservation.create({
        tenant: u._id,
        box: box._id,
        date: '2026-10-05',
        start: 8 * 60,
        end: 12 * 60,
        payType: 'total',
        method: 'mp',
        total: 40000,
        paid: 40000,
        status: 'confirmada',
        payments: [],
      });
    // La cuenta de Laura pasa a ser de Paula (que está en el padrón); la CUIT de Martín ARCA no la tiene.
    const datos = { ivaCondition: 'monotributo', address: 'Calle 1, CABA' };
    await User.updateOne({ _id: laura._id }, { name: 'Paula Herrera', cuit: PAULA, ...datos });
    await User.updateOne({ _id: martin._id }, { cuit: SIN_PADRON, ...datos });
    return { paula: laura._id, martin: martin._id };
  }

  it('con el nombre del padrón, y con el de la cuenta si ARCA no la tiene', async () => {
    const t = conArca();
    const ids = await conTurnos();
    const yanina = await loginAs(t.app, 'yanina');
    const run = (id) => yanina.post('/api/invoices/run').send({ period: '2026-10', tenant: String(id) });
    expect((await run(ids.paula)).body.emitidas).toHaveLength(1);
    expect((await run(ids.martin)).body.emitidas).toHaveLength(1);
    expect((await Invoice.findOne({ tenant: ids.paula })).receptorName).toBe('HERRERA PAULA');
    expect((await Invoice.findOne({ tenant: ids.martin })).receptorName ?? null).toBeNull();
    // El pase del padrón y el de factura son dos: se pidió uno de cada uno.
    expect(t.sim.logins).toEqual(['ws_sr_padron_a13', 'wsfe']);
    // El nombre del archivo es el de la cuenta (el que ve la dueña en la lista).
    const pdf = await yanina.get(`/api/invoices/${(await Invoice.findOne({ tenant: ids.paula })).id}/pdf`);
    expect(pdf.headers['content-disposition']).toContain(
      "filename*=UTF-8''Factura%20-%20Paula%20Herrera%20-%20octubre%20de%202026.pdf",
    );
  });

  it('si el padrón no contesta, se factura igual con el nombre de la cuenta y no se insiste', async () => {
    const t = conArca();
    await conTurnos();
    t.sim.fallar('getPersona', 'cortar');
    const yanina = await loginAs(t.app, 'yanina');
    const r = (await yanina.post('/api/invoices/run').send({ period: '2026-10' })).body;
    expect(r.emitidas).toHaveLength(2);
    expect(t.sim.cuantos('getPersona')).toBe(1);
    expect((await Invoice.find()).map((i) => i.receptorName ?? null)).toEqual([null, null]);
  });

  it('tampoco se insiste en el pedido de la que sigue, por 10 minutos', async () => {
    const t = conArca();
    const ids = await conTurnos();
    const yanina = await loginAs(t.app, 'yanina');
    const after = (minutes) => t.setNow(new Date(FIXED_NOW.getTime() + minutes * 60_000));
    /** Le factura un turno de ese día y devuelve con qué nombre salió. */
    const bill = async (id, date = '2026-10-05') => {
      const body = { from: date, to: date, tenant: String(id) };
      const [issued] = (await yanina.post('/api/invoices/run').send(body)).body.emitidas;
      return (await Invoice.findById(issued.id)).receptorName ?? null;
    };
    const model = (await Reservation.findOne({ tenant: ids.paula })).toObject();
    for (const date of ['2026-10-06', '2026-10-07'])
      await Reservation.create({ ...model, _id: undefined, date });
    t.sim.fallar('getPersona', 'cortar');
    expect(await bill(ids.martin)).toBeNull();
    expect(await bill(ids.paula)).toBeNull();
    after(9);
    expect(await bill(ids.paula, '2026-10-06')).toBeNull();
    expect(t.sim.cuantos('getPersona')).toBe(1);
    // «Traer de ARCA» lo toca ella: le pregunta igual.
    expect((await yanina.post('/api/invoices/padron').send({ cuit: PAULA })).body.ok).toBe(true);
    after(10);
    expect(await bill(ids.paula, '2026-10-07')).toBe('HERRERA PAULA');
    expect(t.sim.cuantos('getPersona')).toBe(3);
  });
});
