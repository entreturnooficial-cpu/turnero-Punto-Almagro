import { describe, it, expect } from 'vitest';
import * as T from '../src/utils/mail-templates.util.js';
import { mailHtml } from '../src/utils/mail-html.util.js';
import { rangeLabel } from '../src/utils/invoice-range.util.js';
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
    ['Anotamos un turno tuyo', T.turnoAnotado(u, turn)],
    ['Sacamos un turno que te habíamos anotado', T.turnoSacado(u, turn)],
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

describe('el botón lleva derecho a ese turno, también desde la campanita', () => {
  const [r, after] = [turn, weeks[1]].map((x) => ({ ...x, _id: 't1', cancel: { refund: 30000 } }));
  const answer = 'https://x.test/mis-reservas?turno=t1';

  it.each([
    ['la que se confirmó', T.reservaConfirmadaMP(u, [r], 30000)],
    ['la que se canceló', T.reservaCancelada(u, r, refund, true)],
    ['la que se le devolvió', T.devolucionHecha(u, r)],
    ['el saldo que pagó', T.saldoRegistrado(u, r, 30000)],
    ['la que le reservó la administración', T.teReservaronUnTurno(u, r)],
    ['la de mañana', T.recordatorioManana(u, r)],
    ['la que cambió de día', T.reservaCambiadaDeDia(u, r, after, true)],
    ['un equipo que alquiló', T.maquinaAlquilada(u, r, rental, 9000)],
    ['un equipo que se quitó', T.maquinaQuitada(u, r, rental, true)],
  ])('a ella, en Mis reservas: %s', (_which, [, , { button }]) => {
    expect(button).toEqual({ label: 'Ver el turno', path: '/mis-reservas?turno=t1' });
  });

  it.each([
    ['la reserva nueva', T.nuevaReservaParaAdmin(u, [r, after], 30000)],
    ['la cancelada, si no hay nada para devolver en mano', T.cancelacionParaAdmin(u, r, refund, [])],
    ['el saldo que le pagaron', T.saldoPagadoParaAdmin(u, r, 30000)],
    ['la que cambió de día', T.reservaCambiadaParaAdmin(u, after, r, false)],
    ['el cambio de consultorio confirmado', T.cambioDeBoxConfirmado(u, r)],
    ['un equipo alquilado', T.maquinaAlquiladaParaAdmin(u, r, rental, 9000)],
    ['un equipo que quitó', T.maquinaQuitadaParaAdmin(u, r, rental, [])],
  ])('a la administradora, en la agenda de ese día: %s', (_which, [, , { button }]) => {
    expect(button).toEqual({ label: 'Ver en la agenda', path: '/admin/agenda?dia=2027-01-05&turno=t1' });
  });

  it('con varios turnos juntos, a Mis reservas; si tiene que decir si le sirve el cambio, a responder', () => {
    const button = (mail) => mail[2].button;
    expect(button(T.reservaConfirmadaMP(u, weeks, 30000)).path).toBe('/mis-reservas');
    for (const mail of [T.recordatorioManana(u, r, answer), T.cambioDeBoxParaConfirmar(u, after, r, answer)])
      expect(button(mail)).toEqual({ label: 'Responder', url: answer });
  });
});

describe('los horarios que se liberan', () => {
  const slot = (date, start = 480, on = box) => ({ box: on, date, start, end: start + 240 });
  const other = { _id: 'b2', name: 'Consultorio' };
  const [DAY, NEXT] = ['2027-01-12', '2027-01-14'];

  it('uno solo abre ese turno; varios se listan, y dice cuántos son y desde cuándo', () => {
    expect(T.seLiberoHorario(u, box, DAY, slot(DAY))[2].button).toEqual({
      label: 'Reservarlo',
      path: '/agenda/b1?dia=2027-01-12&turno=480-720',
    });
    const mail = T.seLiberaronHorarios(u, [slot(DAY), slot(DAY, 960), slot(NEXT)]);
    expect(mail[0]).toBe('¡Se liberaron 3 horarios que esperabas! · desde el mar 12/1, 8 a 12 h');
    expect(titleOf(mail)).toBe('¡Se liberaron 3 horarios que esperabas!');
    expect(mail[1]).toContain(
      '• Gabinete · Martes 12 de enero · 08:00 a 12:00\n• Gabinete · Martes 12 de enero · 16:00 a 20:00\n• Gabinete · Jueves 14 de enero · 08:00 a 12:00\n',
    );
  });

  it('si son muchísimos, lista los de una semana y dice cuántos más hay', () => {
    const many = Array.from({ length: 24 }, (_, i) => slot(`2027-01-${String(4 + i).padStart(2, '0')}`));
    const [subject, text] = T.seLiberaronHorarios(u, many);
    expect(subject).toMatch(/^¡Se liberaron 24 horarios que esperabas!/);
    expect(text.match(/^• /gm)).toHaveLength(21);
    expect(text).toContain('• Gabinete · Domingo 24 de enero · 08:00 a 12:00\nY 3 más.\n\nEntrá a reservar');
  });

  it('el botón de varios abre ese día, o esa semana si son de días distintos; de dos consultorios, se elige', () => {
    const path = (...slots) => T.seLiberaronHorarios(u, slots)[2].button.path;
    expect(path(slot(DAY), slot(DAY, 720))).toBe('/agenda/b1?dia=2027-01-12');
    expect(path(slot(DAY), slot(NEXT))).toBe('/agenda/b1?dia=2027-01-12&vista=semana');
    expect(path(slot(DAY), slot(DAY, 480, other))).toBe('/agenda?dia=2027-01-12');
    expect(path(slot(DAY), slot(NEXT, 480, other))).toBe('/agenda?dia=2027-01-12&vista=semana');
  });
});

describe('de qué fechas es la factura', () => {
  it.each([
    ['un mes entero', '2026-10-01', '2026-10-31', 'de octubre de 2026'],
    ['unos días', '2026-10-06', '2026-10-15', 'del 06/10/2026 al 15/10/2026'],
    ['un solo día, sin repetirlo', '2026-10-06', '2026-10-06', 'del 06/10/2026'],
  ])('%s', (_which, from, to, when) => {
    const inv = { pointOfSale: 4, number: 1, amount: 100000, cae: '1', caeDue: '2026-11-10' };
    const [subject, text] = T.facturaEmitida(u, { ...inv, periodLabel: rangeLabel(from, to) });
    expect(subject).toBe(`Factura del alquiler ${when}`);
    expect(text).toContain(`, del alquiler de consultorios ${when}.`);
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

it('si el turno pasó a salir más mientras pagaba el saldo, dice cuánto le falta; si no, que está todo abonado', () => {
  const text = (left) => T.saldoRegistrado(u, turn, 30000, { left })[1];
  expect(text(40000)).toMatch(
    /el pago del saldo \(\$30\.000\)[^]*\n\nTodavía quedan \$40\.000 por pagar: el precio del turno cambió\.$/,
  );
  for (const left of [0, undefined]) expect(text(left)).toMatch(/\n\nYa está todo abonado\.$/);
});

it('la plata que ya volvió sola no la manda a buscar entre las devoluciones que faltan', () => {
  for (const [, text, { button }] of [
    T.saldoDeMasParaAdmin(u, turn, 30000, 'ya estaba pagado'),
    T.maquinaSinLugarParaAdmin(u, rental, 9000),
    T.pagoSinTurnoParaAdmin(u, 60000, 1, 'llegó tarde', [turn]),
  ]) {
    expect(text).toContain(
      '\n\nEl sistema le devuelve ese pago entero por Mercado Pago: no tenés que hacer nada. Si no pudiera, lo vas a ver en Pagos → Devoluciones.',
    );
    expect(button).toEqual({ label: 'Ver en Pagos', path: '/admin/pagos' });
  }
});

describe('al cambiarle el turno de día o de consultorio', () => {
  const other = { _id: 'b2', name: 'Consultorio' };
  const before = { ...turn, refund: 0, undone: 0 };
  /** Los dos mails: el que cuenta el cambio y el que pregunta si le sirve. */
  const both = (after, options, was = before) => [
    T.reservaCambiadaDeDia(u, was, after, true, options)[1],
    T.cambioDeBoxParaConfirmar(u, was, after, 'https://x', options)[1],
  ];

  it('lo que pagó sigue valiendo; si no pagó nada, no se le dice', () => {
    for (const text of both({ ...turn, date: '2027-01-12' }))
      expect(text).toMatch(/Martes 12 de enero · 08:00 a 12:00\n\nLo que pagaste sigue valiendo\.(\n|$)/);
    const [moved, ask] = both({ ...turn, date: '2027-01-12', paid: 0 });
    expect(moved).toMatch(/Ahora: Gabinete · Martes 12 de enero · 08:00 a 12:00$/);
    expect(ask).toMatch(/Ahora: Gabinete · Martes 12 de enero · 08:00 a 12:00\n\nDecinos si te sirve\./);
    expect(ask).toContain(', elegir otro día o cancelar:\nhttps://x');
    for (const text of both({ ...turn, box: other, paid: 0 }))
      expect(text).toMatch(/08:00 a 12:00\n\nEl precio del turno no cambia\./);
  });

  it('si sale más, dice cuánto falta y cómo pagarlo: por Mercado Pago, solo si está conectado', () => {
    const after = { ...turn, box: other, total: 100000 };
    const price =
      'Lo que pagaste sigue valiendo. El precio del turno pasó de $60.000 a $100.000: quedan $70.000 por pagar';
    for (const text of both(after)) expect(text).toContain(`${price}, desde «Mis reservas».`);
    for (const text of both(after, { online: false })) {
      expect(text).toContain(`${price}. Arreglalos con la administración.`);
      expect(text).not.toContain('Mis reservas');
    }
  });

  it('si le vuelve todo lo que pagó, igual le dice que seguía valiendo', () => {
    const after = { ...turn, box: other, total: 0, paid: 0 };
    for (const text of both(after, {}, { ...before, refund: 30000 }))
      expect(text).toContain(
        'Lo que pagaste sigue valiendo. El precio del turno pasó de $60.000 a $0: te devolvemos $30.000',
      );
  });
});

describe('un turno que la administradora anota después de que pasó', () => {
  it('uno de hace casi un año dice de cuál es: si no, «Mar 5/1» parece el de la semana que viene', () => {
    const old = (today) => [T.turnoAnotado(u, turn, { today }), T.turnoSacado(u, turn, { today })];
    for (const [subject, text] of old('2027-12-28')) expect(`${subject}${text}`).not.toMatch(/2027|\/27/); // mismo año
    for (const [subject, text] of old('2028-02-01')) {
      expect(subject).toMatch(/ · Mar 5\/1\/27, 8 a 12 h$/);
      expect(text).toMatch(/este turno (tuyo )?de 2027[: ]/);
      expect(text).toContain('\nGabinete · Martes 5 de enero · 08:00 a 12:00\n'); // así el mail arma la tarjeta
    }
    const december = { ...turn, date: '2026-12-30' };
    const [subject, text] = T.turnoAnotado(u, december, { today: '2027-01-02' });
    expect(`${subject}${text}`).not.toMatch(/2026|\/26/); // el de la semana pasada se entiende
  });

  it('y cuando le registran el saldo, también, en la tarjeta del turno', () => {
    const when = 'Gabinete · Martes 5 de enero de 2027 · 08:00 a 12:00';
    const today = '2028-02-01';
    const paid = [
      { r: turn, amount: 30000 },
      { r: { ...turn, date: '2028-01-25' }, amount: 20000 },
    ];
    const one = T.saldoRegistrado(u, turn, 30000, { today });
    expect(one[0]).toBe('Pago del saldo registrado · Mar 5/1/27, 8 a 12 h');
    expect(one[1]).toContain(`de tu reserva:\n${when}\n\nYa está todo abonado.`);
    const many = T.saldosRegistrados(u, paid, { today });
    expect(many[0]).toBe('Pago de los saldos registrado · 2 turnos desde el mar 5/1/27, 8 a 12 h');
    expect(many[1]).toContain(
      `\n• ${when} · $30.000\n• Gabinete · Martes 25 de enero · 08:00 a 12:00 · $20.000\n`,
    );
    const admin = T.saldoPagadoParaAdmin(u, turn, 30000, { today });
    expect(admin[0]).toBe('Saldo pagado: Laura Gómez · Mar 5/1/27, 8 a 12 h');
    expect(admin[1]).toBe(`Laura Gómez pagó el saldo de $30.000 por Mercado Pago.\n${when}`);
    const same = { today: '2027-01-20' };
    for (const [subject, body] of [
      T.saldoRegistrado(u, turn, 1, same),
      T.saldosRegistrados(u, paid.slice(0, 1), same),
    ])
      expect(`${subject}${body}`).not.toMatch(/2027|\/27/);
  });

  const text = (over, options) => T.turnoAnotado(u, { ...turn, method: 'efectivo', ...over }, options)[1];

  it('dice lo abonado y, solo si falta algo, el saldo y cómo pagarlo', () => {
    expect(text()).toContain(
      '\n\nAbonado: $30.000 en efectivo.\nSaldo: $30.000.\n\nEl saldo lo podés pagar por Mercado Pago desde «Mis reservas».\n\n',
    );
    expect(text({ paid: 0 })).toContain('\n\nTodavía no está abonado.\nSaldo: $60.000.\n\n');
    const whole = text({ paid: 60000 });
    expect(whole).toContain('\n\nAbonado: $60.000 en efectivo.\n\n¿No es tuyo? Avisale a la administración.');
    expect(whole).not.toMatch(/Saldo|Mercado Pago/);
  });

  it('si el consultorio no puede cobrar por Mercado Pago, no la manda a pagar por ahí', () => {
    const offline = { online: false };
    expect(text({}, offline)).toContain(
      '\nSaldo: $30.000.\n\nEl saldo arreglalo con la administración.\n\n¿No es tuyo?',
    );
    expect(text({}, offline)).not.toMatch(/Mercado Pago/);
    expect(text({ paid: 60000 }, offline)).not.toMatch(/saldo/i);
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
