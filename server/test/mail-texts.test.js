import { describe, it, expect } from 'vitest';
import * as T from '../src/utils/mail-templates.util.js';
import { mailHtml } from '../src/utils/mail-html.util.js';
import { refundFor } from '../src/utils/refund-policy.util.js';
import { DEFAULT_SETTINGS } from '../src/utils/constants/settings.constants.js';

/* Lo que dicen los mails y la campanita: de qué turno se trata, con qué equipos y cuánto falta pagar. */
const u = { name: 'Laura Gómez' };
const box = { _id: 'b1', name: 'Gabinete' };
const turn = {
  box,
  date: '2027-01-05',
  start: 480,
  end: 720,
  total: 60000,
  paid: 30000,
  payType: 'sena',
  method: 'mp',
  machines: [],
};
const weeks = ['2027-01-05', '2027-01-12', '2027-01-19', '2027-01-26'].map((date) => ({ ...turn, date }));
const rental = { name: 'Sculp', date: turn.date, start: 600, end: 690, amount: 9000 };
const refund = { amount: 30000, rule: 'Regla.' };
const titleOf = ([subject, text, look]) =>
  mailHtml({ subject, text, look, clientUrl: 'https://x.test' }).match(/<h1[^>]*>([^<]*)<\/h1>/)[1];

describe('la campanita dice de qué turno se trata', () => {
  const WHEN = 'Mar 5/1, 8 a 12 h';

  it.each([
    ['Recordatorio: mañana tenés turno', T.recordatorioManana(u, turn)],
    ['Reserva confirmada', T.reservaConfirmadaMP(u, [turn], 30000)],
    ['Nueva reserva: Laura Gómez', T.nuevaReservaParaAdmin(u, [turn], 30000)],
    ['Reserva cancelada', T.reservaCancelada(u, turn, refund, false)],
    ['Cancelación: Laura Gómez', T.cancelacionParaAdmin(u, turn, refund, [])],
    ['Pago del saldo registrado', T.saldoRegistrado(u, turn, 30000)],
    ['Saldo pagado: Laura Gómez', T.saldoPagadoParaAdmin(u, turn, 30000)],
    ['Saldo pagado de más: Laura Gómez', T.saldoDeMasParaAdmin(u, turn, 30000, 'ya estaba pagado')],
    ['Un pago que se devuelve: Laura Gómez', T.pagoSinTurnoParaAdmin(u, 60000, 1, 'llegó tarde', [turn])],
    ['Equipo quitado del turno', T.maquinaQuitada(u, turn, rental, false)],
    ['Quitó un equipo: Laura Gómez', T.maquinaQuitadaParaAdmin(u, turn, rental, [])],
    ['¡Se liberó un horario que esperabas!', T.seLiberoHorario(u, box, turn.date, turn)],
    ['Te reservaron un turno', T.teReservaronUnTurno(u, turn)],
    ['Cambio de día: Laura Gómez', T.reservaCambiadaParaAdmin(u, weeks[1], turn, false)],
    ['Te cambiamos de consultorio, ¿te sirve?', T.cambioDeBoxParaConfirmar(u, weeks[1], turn, 'https://x')],
    ['Laura Gómez confirmó el cambio de consultorio', T.cambioDeBoxConfirmado(u, turn)],
  ])('%s', (what, mail) => {
    expect(mail[0]).toBe(`${what} · ${WHEN}`);
    expect(titleOf(mail)).toBe(what); // en el título del mail no va: abajo está la tarjeta del turno
  });

  it('de un equipo, a qué hora se usa; de varios turnos juntos, cuántos son y desde cuándo', () => {
    expect(T.maquinaAlquilada(u, turn, rental, 9000)[0]).toBe('Equipo alquilado · Mar 5/1, 10 a 11:30 h');
    expect(T.maquinaAlquiladaParaAdmin(u, turn, rental, 9000)[0]).toMatch(/ · Mar 5\/1, 10 a 11:30 h$/);
    expect(T.maquinaSinLugarParaAdmin(u, rental, 9000)[0]).toMatch(/ · Mar 5\/1, 10 a 11:30 h$/);
    const [subject] = T.nuevaReservaParaAdmin(u, weeks, 30000);
    expect(subject).toBe('Nueva reserva: Laura Gómez · 4 turnos desde el mar 5/1, 8 a 12 h');
  });
});

describe('los mails de la reserva', () => {
  const both = (rs) => [T.reservaConfirmadaMP(u, rs, 30000)[1], T.nuevaReservaParaAdmin(u, rs, 30000)[1]];

  it('dicen los equipos que se sumaron, a ella y a la administración', () => {
    const machines = [{ name: 'Sculp', pricePerHour: 10000 }];
    for (const text of both([{ ...turn, machines }]))
      expect(text).toContain('• Gabinete · Martes 5 de enero · 08:00 a 12:00\nCon Sculp.\n');
    for (const text of both(weeks.map((r) => ({ ...r, machines }))))
      expect(text).toContain('Martes 26 de enero · 08:00 a 12:00\nTodos con Sculp.\n');
    for (const text of both([turn])) expect(text).not.toMatch(/\bCon\b/);
  });

  it('dicen el saldo de cada turno y el de todos', () => {
    for (const text of both([turn])) expect(text).toContain('\nSaldo a abonar antes del turno: $30.000');
    for (const text of both(weeks))
      expect(text).toContain('\nSaldo a abonar antes de cada turno: $30.000 ($120.000 en total)');
    const [subject, text, look] = T.reservaConfirmadaMP(u, [turn], 30000);
    const html = mailHtml({ subject, text, look, clientUrl: 'https://x.test' });
    expect(html).toMatch(/>Saldo a abonar antes del turno<\/td><td[^>]*>\$30\.000</); // en su fila, como los demás datos
  });
});

describe('las cancelaciones', () => {
  const now = { date: '2026-12-31', min: 600 }; // faltan cinco días para el turno
  const rule = (r, options) => refundFor(DEFAULT_SETTINGS, r, now, options);
  const unpaid = { ...turn, paid: 0 };

  it('sin haber pagado nada, se dice una sola vez que no hay devolución', () => {
    const hers = T.reservaCancelada(u, unpaid, rule(unpaid), false)[1];
    expect(hers).toMatch(/Todavía no habías abonado nada: no corresponde devolución\.$/);
    const byAdmin = T.reservaCancelada(u, unpaid, rule(unpaid, { byAdmin: true }), true)[1];
    expect(byAdmin).toMatch(/Cancelado por la administración: todavía no se había abonado nada\.$/);
    const toAdmin = T.cancelacionParaAdmin(u, unpaid, rule(unpaid), [])[1];
    expect(toAdmin).toMatch(/Todavía no había abonado nada: no corresponde devolución\.$/);
  });

  it('a la administración se le cuenta la regla; a quien canceló se le habla', () => {
    const paid = { ...turn, payType: 'total', paid: 60000 };
    const mp = (amount) => [{ method: 'mp', amount }];
    expect(T.reservaCancelada(u, turn, rule(turn), false)[1]).toMatch(
      /\nCancelás con menos de 7 días de anticipación: la seña no se devuelve\.\nNo corresponde devolución\.$/,
    );
    expect(T.cancelacionParaAdmin(u, turn, rule(turn), [])[1]).toMatch(
      /\nCanceló con menos de 7 días de anticipación: la seña no se devuelve\.\nNo corresponde devolución\.$/,
    );
    expect(T.cancelacionParaAdmin(u, paid, rule(paid), mp(30000))[1]).toMatch(
      /\nCanceló con menos de 7 días de anticipación y había pagado el total: se devuelve el 50%\.\nEl sistema le devuelve \$30\.000/,
    );
    const early = { ...paid, date: '2027-01-26' };
    expect(T.cancelacionParaAdmin(u, early, rule(early), mp(60000))[1]).toMatch(
      /\nCanceló con 7 días o más de anticipación: se devuelve todo lo abonado\.\n/,
    );
  });
});

it('el vencimiento del CAE se escribe como en la factura', () => {
  const invoice = {
    periodLabel: 'diciembre de 2026',
    pointOfSale: 1,
    number: 2,
    invoiceNumber: 1,
    amount: 100,
    cae: '86471000000169',
    caeDue: '2027-01-10',
  };
  for (const mail of [T.facturaEmitida(u, invoice), T.notaDeCreditoEmitida(u, invoice)])
    expect(mail[1]).toContain('CAE: 86471000000169 (vence el 10/01/2027).');
});
