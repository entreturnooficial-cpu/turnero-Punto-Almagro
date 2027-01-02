import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from '../src/utils/mail-templates.util.js';
import { mailHtml, mailText } from '../src/utils/mail-html.util.js';
import { createMailer } from '../src/adapters/mail.adapter.js';

const clientUrl = 'https://turnos.example.com';
const u = { name: 'Laura Gómez', profession: 'Kinesióloga', phone: '11 5555-1111', email: 'laura@demo.com' };
const box = { _id: 'b1', name: 'Box 1' };
const r = {
  _id: 'r1',
  box,
  date: '2026-12-01',
  start: 480,
  end: 720,
  total: 40000,
  paid: 20000,
  payType: 'sena',
  method: 'efectivo',
  cancel: { refund: 20000 },
};
const otro = { ...r, _id: 'r2', box: { _id: 'b2', name: 'Box 2' }, date: '2026-12-03', total: 30000 };
const link = `${clientUrl}/confirmar?token=abc_-123`;
const refund = { amount: 20000, rule: 'Con más de 48 horas se devuelve todo.' };
const rental = { name: 'Depiladora láser', date: r.date, start: 480, end: 600, amount: 10000 };
const factura = {
  periodLabel: 'noviembre de 2026',
  pointOfSale: 3,
  number: 7,
  invoiceNumber: 6,
  amount: 40000,
  cae: '86471000000013',
  caeDue: '10/12/2026',
};

/** Todos los mails que manda el sistema, con datos de ejemplo. */
const MAILS = {
  registroRecibido: T.registroRecibido(u),
  nuevaSolicitud: T.nuevaSolicitud(u),
  aprobado: T.cambioDeEstado.aprobado(u),
  rechazado: T.cambioDeEstado.rechazado(u),
  suspendido: T.cambioDeEstado.suspendido(u),
  restablecerClave: T.restablecerClave(u, link),
  claveCambiada: T.claveCambiada(u),
  reservaCancelada: T.reservaCancelada(u, r, refund, false),
  cancelacionParaAdmin: T.cancelacionParaAdmin(u, r, refund, [{ method: 'mp', amount: 20000 }]),
  devolucionHecha: T.devolucionHecha(u, r),
  reservaConfirmadaMP: T.reservaConfirmadaMP(u, [r, otro], 20000),
  nuevaReservaParaAdmin: T.nuevaReservaParaAdmin(u, [r], 20000),
  saldoRegistrado: T.saldoRegistrado(u, r, 20000),
  saldosRegistrados: T.saldosRegistrados(u, [
    { r, amount: 20000 },
    { r: otro, amount: 10000 },
  ]),
  saldoPagadoParaAdmin: T.saldoPagadoParaAdmin(u, r, 20000),
  pagoSinTurno: T.pagoSinTurno(u, 20000),
  saldoDeMasParaAdmin: T.saldoDeMasParaAdmin(u, r, 20000, 'el turno ya estaba pago'),
  pagoSinTurnoParaAdmin: T.pagoSinTurnoParaAdmin(u, 20000, 123, 'ese turno ya estaba pagado'),
  maquinaAlquilada: T.maquinaAlquilada(u, r, rental, 10000),
  maquinaAlquiladaParaAdmin: T.maquinaAlquiladaParaAdmin(u, r, rental, 10000),
  maquinaSinLugarParaAdmin: T.maquinaSinLugarParaAdmin(u, rental, 10000),
  maquinaQuitada: T.maquinaQuitada(u, r, rental, true),
  maquinaQuitadaParaAdmin: T.maquinaQuitadaParaAdmin(u, r, rental, [{ method: 'manual', amount: 5000 }]),
  seLiberoHorario: T.seLiberoHorario(u, box, r.date, r),
  seLiberaronHorarios: T.seLiberaronHorarios(u, [r, otro]),
  teReservaronUnTurno: T.teReservaronUnTurno(u, r),
  turnoAnotado: T.turnoAnotado(u, r),
  turnoSacado: T.turnoSacado(u, r),
  recordatorioManana: T.recordatorioManana(u, r),
  mpCuentaCaida: T.mpCuentaCaida(),
  reservaCambiadaDeDia: T.reservaCambiadaDeDia(u, r, otro, true),
  reservaCambiadaParaAdmin: T.reservaCambiadaParaAdmin(u, r, otro, true),
  cambioDeBoxParaConfirmar: T.cambioDeBoxParaConfirmar(u, r, otro, link),
  cambioDeBoxConfirmado: T.cambioDeBoxConfirmado(u, r),
  devolucionMpHecha: T.devolucionMpHecha(u, 20000, 'por la reserva cancelada'),
  devolucionAMano: T.devolucionAMano(u, 20000, true),
  devolucionTrabadaParaAdmin: T.devolucionTrabadaParaAdmin([{ amount: 20000, tenant: u }]),
  pagoSobrante: T.pagoSobrante(u, 20000, 'el turno ya estaba pago'),
  confirmarMail: T.confirmarMail(u, link),
  notaDeCreditoEmitida: T.notaDeCreditoEmitida(u, factura),
  facturaEmitida: T.facturaEmitida(u, factura),
  copiaFallo: T.copiaFallo('Access Denied'),
};
const htmlOf = ([subject, text, look]) => mailHtml({ subject, text, look, clientUrl });
const SIN_BOTON = ['registroRecibido', 'rechazado', 'suspendido', 'claveCambiada', 'copiaFallo'];
const hrefs = (html) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

it('con un logo propio va ese, del tamaño que entra sin deformarse', () => {
  const logo = { src: 'https://api.example.com/api/public/logo?v=ab12cd34', width: 448, height: 100 };
  const html = mailHtml({ subject: 'Hola', text: 'Texto', logo, clientUrl });
  expect(html).toContain(`src="${logo.src}" width="224" height="50"`);
  expect(html).not.toContain('logo-punto-almagro.png');
});

describe('Mails con diseño', () => {
  it('están todos los que manda el sistema', () => {
    const nombres = Object.keys(T).filter((k) => !['reservationText', 'cambioDeEstado'].includes(k));
    expect(Object.keys(MAILS)).toEqual(expect.arrayContaining(nombres));
  });

  it.each(Object.entries(MAILS))('%s: lleva el logo, la etiqueta y su botón', (name, mail) => {
    const html = htmlOf(mail);
    expect(html).toContain(`${clientUrl}/logo-punto-almagro.png`);
    expect(html).toContain(`>${mail[2].tag}</span>`);
    expect(html).not.toMatch(/undefined|\[object|NaN/);
    const button = mail[2].button;
    expect(Boolean(button)).toBe(!SIN_BOTON.includes(name));
    // El encabezado siempre linkea al sitio; lo demás, solo al botón.
    const url = button && (button.url ?? clientUrl + button.path);
    expect(new Set(hrefs(html))).toEqual(new Set([clientUrl, ...(url ? [url] : [])]));
  });

  it('los turnos salen como tarjeta, y en un cambio se ve cuál era y cuál es', () => {
    const html = htmlOf(MAILS.reservaCambiadaDeDia);
    expect(html).toMatch(/ANTES<\/div>.*line-through;">Box 1</);
    expect(html).toMatch(/AHORA<\/div>.*">Box 2</);
    expect(html).toContain('Jueves 3 de diciembre<br>08:00 a 12:00');
    expect(htmlOf(MAILS.reservaConfirmadaMP)).toMatch(/>Box 1<[\s\S]*>Box 2</);
    expect(htmlOf(MAILS.seLiberaronHorarios)).toMatch(/>Box 1<[\s\S]*>Box 2</);
  });

  it('si se pagaron varios juntos, cada tarjeta dice cuánto y el total va en su fila', () => {
    const html = htmlOf(MAILS.saldosRegistrados);
    expect(html).toMatch(/>Box 1<[\s\S]*08:00 a 12:00 · <strong[^>]*>\$20\.000<\/strong>[\s\S]*>Box 2</);
    expect(html).toMatch(/>Box 2<[\s\S]*08:00 a 12:00 · <strong[^>]*>\$10\.000<\/strong>/);
    expect(html).toMatch(/>Total<\/td><td[^>]*>\$30\.000</);
    expect(htmlOf(MAILS.saldoRegistrado)).toMatch(/08:00 a 12:00<\/div>/); // de a uno, igual que siempre
    const old = T.saldoRegistrado(u, { ...r, date: '2025-12-04' }, 20000, { today: '2026-11-25' });
    expect(htmlOf(old)).toContain('Jueves 4 de diciembre de 2025<br>08:00 a 12:00');
  });

  it('lo que escribe la gente no puede meter código ni links en el mail', () => {
    const malo = { ...u, name: '<a href="https://malo.example">Entrá</a> https://malo.example' };
    const html = htmlOf(T.nuevaSolicitud(malo));
    expect(html).toContain('&lt;a href=&quot;');
    expect(hrefs(html).join()).not.toContain('malo');
  });

  it('la versión de solo texto también trae el link, una sola vez', () => {
    const textOf = ([, text, look]) => mailText({ text, look, clientUrl });
    expect(textOf(MAILS.aprobado)).toMatch(/Agendá tu espacio: https:\/\/turnos\.example\.com\/agenda$/);
    // El aviso de la lista de espera abre ese box, ese día, en ese turno.
    expect(textOf(MAILS.seLiberoHorario)).toMatch(
      /Reservarlo: \S+\/agenda\/b1\?dia=2026-12-01&turno=480-720$/,
    );
    expect(textOf(MAILS.confirmarMail).split(link)).toHaveLength(2);
    expect(textOf(MAILS.claveCambiada)).toBe(MAILS.claveCambiada[1]);
  });
});

describe('Cómo contestar, al pie del mail', () => {
  const [subject, text, look] = MAILS.reservaConfirmadaMP;
  const email = 'yanina@ejemplo.com';
  const whatsapp = 'https://wa.me/5491123456789?text=Hola%2C%20soy%20Laura';
  const both = (reply) => ({
    html: mailHtml({ subject, text, look, reply, clientUrl }),
    plain: mailText({ text, look, reply, clientUrl }),
  });

  it('por mail, por WhatsApp o las dos cosas, según lo que haya cargado', () => {
    const all = both({ email, whatsapp });
    expect(all.html).toMatch(
      /¿Tenés una duda\? Contestá este mail o <a [^>]*>escribinos por WhatsApp<\/a>\./,
    );
    expect(hrefs(all.html)).toContain(whatsapp);
    expect(all.plain).toMatch(
      /Ver mis reservas: \S+\n\n¿Tenés una duda\? Contestá este mail o escribinos por WhatsApp: https:\/\/wa\.me\/5491123456789$/,
    );
    expect(both({ email, whatsapp: '' }).html).toContain('¿Tenés una duda? Contestá este mail.');
    expect(both({ email: '', whatsapp }).html).toMatch(
      /¿Tenés una duda\? <a [^>]*>Escribinos por WhatsApp<\/a>\./,
    );
  });

  it('sin nada cargado no promete que alguien contesta', () => {
    for (const { html, plain } of [both(undefined), both({ email: '', whatsapp: '' })]) {
      expect(html + plain).not.toContain('¿Tenés una duda?');
      expect(plain).toMatch(/Ver mis reservas: \S+$/);
    }
  });
});

describe('Envío por Resend', () => {
  afterEach(() => vi.unstubAllGlobals());
  const env = {
    features: { resend: true },
    RESEND_API_KEY: 'x',
    MAIL_FROM: 'a@b.com',
    CLIENT_URL: clientUrl,
  };

  it('la respuesta va al mail de la administradora; si esa dirección no sirve, el mail sale igual', async () => {
    const [subject, text, look] = MAILS.reservaConfirmadaMP;
    const reply = { email: 'yanina@ejemplo.com', whatsapp: '' };
    const logger = { error: vi.fn(), warn: vi.fn() };
    const send = async (...statuses) => {
      const fetch = vi.fn(async () => new Response('{"message":"motivo"}', { status: statuses.shift() }));
      vi.stubGlobal('fetch', fetch);
      const res = await createMailer(env, logger).send({ to: u.email, subject, text, look, reply });
      return { ok: res.ok, sent: fetch.mock.calls.map(([, o]) => JSON.parse(o.body)) };
    };

    const good = await send(200);
    expect(good.ok).toBe(true);
    expect(good.sent.map((m) => m.reply_to)).toEqual([reply.email]);

    const rejected = await send(422, 200);
    expect(rejected.ok).toBe(true);
    expect(rejected.sent.map((m) => m.reply_to)).toEqual([reply.email, undefined]);
    expect(rejected.sent[1].html).not.toContain('Contestá este mail');

    // Si Resend está caído no insiste: no es por la dirección.
    const down = await send(503);
    expect(down).toMatchObject({ ok: false, sent: { length: 1 } });
  });

  it('los adjuntos van en base64, con su nombre; también si hay que mandarlo de nuevo', async () => {
    const [subject, text, look] = T.facturaEmitida(u, { ...factura, attached: true });
    const content = Buffer.from('%PDF-1.3 \u00ff factura', 'latin1');
    const files = [{ name: 'Factura - Laura Gómez - noviembre de 2026.pdf', content }];
    const reply = { email: 'yanina@ejemplo.com' };
    const answers = [422, 200];
    const fetch = vi.fn(async () => new Response('{}', { status: answers.shift() }));
    vi.stubGlobal('fetch', fetch);
    const mailer = createMailer(env, { error: vi.fn(), warn: vi.fn() });
    expect((await mailer.send({ to: u.email, subject, text, look, reply, files })).ok).toBe(true);
    const sent = fetch.mock.calls.map(([, o]) => JSON.parse(o.body));
    expect(sent).toHaveLength(2);
    for (const { attachments, text: plain } of sent) {
      expect(attachments).toEqual([{ filename: files[0].name, content: content.toString('base64') }]);
      expect(Buffer.from(attachments[0].content, 'base64').equals(content)).toBe(true);
      expect(plain).toContain('La factura va adjunta en PDF');
      expect(plain).toContain(`Ver mis facturas: ${clientUrl}/mis-reservas?ver=facturas`);
    }
  });

  it('manda las dos versiones: con diseño y solo texto', async () => {
    const fetch = vi.fn(async () => new Response('{"id":"1"}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const [subject, text, look] = MAILS.reservaConfirmadaMP;
    const res = await createMailer(env, { error: vi.fn() }).send({ to: u.email, subject, text, look });
    expect(res.ok).toBe(true);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body).toMatchObject({ from: 'a@b.com', to: u.email, subject });
    expect(body).not.toHaveProperty('reply_to');
    expect(body).not.toHaveProperty('attachments');
    expect(body.html).toContain('Ver mis reservas');
    expect(body.text).toContain('Tus reservas quedaron confirmadas:');
  });
});
