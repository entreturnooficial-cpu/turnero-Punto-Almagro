import { describe, it, expect } from 'vitest';
import { owedTotal } from './reservations.js';

const NOW = new Date('2026-11-25T13:00:00Z').getTime();
const r = (over) => ({ status: 'confirmada', payType: 'sena', total: 40000, paid: 20000, ...over });

describe('owedTotal: lo que suman las reservas sin terminar de pagar (para el tope de la seña)', () => {
  it('cuenta las confirmadas con saldo y las señadas que esperan el pago', () => {
    const list = [
      r({}), // confirmada con saldo: cuenta
      r({ paid: 40000 }), // pagada entera: no cuenta
      r({ status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T13:10:00Z' }), // esperando la seña: cuenta
      r({ status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T12:50:00Z' }), // ya venció: no cuenta
      r({ status: 'pendiente_pago', payType: 'total', paid: 0, holdUntil: '2026-11-25T13:10:00Z' }), // pago total: no
      r({ status: 'cancelada' }), // cancelada: no cuenta
    ];
    expect(owedTotal(list, NOW)).toBe(80000);
  });

  it('sin reservas, no debe nada', () => {
    expect(owedTotal([], NOW)).toBe(0);
  });
});
