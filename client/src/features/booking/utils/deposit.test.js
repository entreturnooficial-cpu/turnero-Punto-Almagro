import { describe, it, expect } from 'vitest';
import { whyNoBooking, whyNoDeposit } from './deposit.js';

const none = { turns: 0, bookings: 0 };
const why = (rules, booking) => whyNoDeposit(rules, { turns: 1, owed: none, ...booking });

describe('por qué una reserva no se puede dejar con seña', () => {
  it('sin reglas, siempre se puede (también con ajustes de antes, sin depositFrom)', () => {
    expect(why({})).toBe('');
    expect(why({ depositFrom: 1, maxBalances: null }, { turns: 12 })).toBe('');
  });

  it('desde 4 turnos juntos: uno suelto no; 4 semanas sí, aunque se saltee alguna', () => {
    const rules = { depositFrom: 4 };
    expect(why(rules)).toBe('Reservando 4 turnos o más juntos');
    expect(why(rules, { turns: 3 })).toBe('Reservando 4 turnos o más juntos');
    expect(why(rules, { turns: 4 })).toBe('');
    expect(why(rules, { turns: 3, asked: 4 })).toBe(''); // una era feriado
    expect(why(rules, { turns: 1, asked: 4 })).toBe('Queda un solo turno: se paga completo');
  });

  it('nunca', () => {
    expect(why({ depositFrom: null }, { turns: 8 })).toBe('Las reservas se pagan completas');
  });

  it('tope de turnos con saldo: de a uno, salvo que la seña sea para varios juntos', () => {
    expect(why({ maxBalances: 0 })).toBe('');
    expect(why({ maxBalances: 0 }, { turns: 4 })).toMatch(/^Con seña se reserva un turno por vez/);
    expect(why({ maxBalances: 2 }, { turns: 4 })).toMatch(/hasta 2 turnos con saldo pendiente: /);
    expect(why({ maxBalances: 0, depositFrom: 4 }, { turns: 4 })).toBe('');
    const owed = { turns: 4, bookings: 1 };
    expect(why({ maxBalances: 0, depositFrom: 4 }, { turns: 4, owed })).toMatch(/^Primero terminá de pagar/);
    expect(why({ maxBalances: 1, depositFrom: 4 }, { turns: 4, owed })).toMatch(
      /hasta 1 reserva con saldo pendiente \(ya tenés 1\)/,
    );
    expect(why({ maxBalances: 2, depositFrom: 4 }, { turns: 4, owed })).toBe('');
  });

  it('con «hasta pagar no reserva otro», si debe algo no reserva nada más; con otro tope, sí, pagando el total', () => {
    const owed = { turns: 4, bookings: 1 };
    expect(whyNoBooking({ maxBalances: 0 }, owed)).toMatch(/^Primero terminá de pagar/);
    expect(whyNoBooking({ maxBalances: 0 }, none)).toBe('');
    expect(whyNoBooking({ maxBalances: 1 }, owed)).toBe('');
    expect(whyNoBooking({ maxBalances: null }, owed)).toBe('');
    const overdue = { turns: 1, bookings: 1, overdue: true };
    expect(whyNoBooking({ maxBalances: 1 }, overdue)).toMatch(/del turno que ya pasó/);
    expect(whyNoBooking({ maxBalances: 0 }, overdue)).toMatch(/del turno que ya pasó/);
    expect(whyNoBooking({ maxBalances: null }, overdue)).toBe('');
  });
});
