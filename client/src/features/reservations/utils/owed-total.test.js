import { describe, it, expect } from 'vitest';
import { owedSummary } from './reservations.js';

const NOW = new Date('2026-11-25T13:00:00Z').getTime();
let last = 0;
const r = (over) => ({
  id: `r${++last}`,
  status: 'confirmada',
  payType: 'sena',
  total: 40000,
  paid: 20000,
  ...over,
});

describe('owedSummary: las reservas sin terminar de pagar', () => {
  it('cuenta las confirmadas con saldo y las señadas que esperan el pago', () => {
    const list = [
      r({}), // confirmada con saldo: cuenta
      r({ paid: 40000 }), // pagada entera: no cuenta
      r({ status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T13:10:00Z' }), // esperando la seña: cuenta
      r({ status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T12:50:00Z' }), // ya venció: no cuenta
      r({ status: 'pendiente_pago', payType: 'total', paid: 0, holdUntil: '2026-11-25T13:10:00Z' }), // pago total: no
      r({ status: 'cancelada' }), // cancelada: no cuenta
    ];
    expect(owedSummary(list, NOW)).toEqual({ turns: 2, bookings: 2, overdue: false });
  });

  it('avisa si alguno de los que debe ya pasó; uno que pasó y está pagado no cuenta', () => {
    expect(owedSummary([r({}), r({ fulfilled: true })], NOW)).toMatchObject({ turns: 2, overdue: true });
    expect(owedSummary([r({}), r({ fulfilled: true, paid: 40000 })], NOW)).toMatchObject({ overdue: false });
  });

  it('los que se reservaron juntos son una sola reserva', () => {
    const list = [r({ groupId: 'g1' }), r({ groupId: 'g1' }), r({})];
    expect(owedSummary(list, NOW)).toMatchObject({ turns: 3, bookings: 2 });
  });

  it('sin reservas, no debe nada', () => {
    expect(owedSummary([], NOW)).toEqual({ turns: 0, bookings: 0, overdue: false });
  });
});
