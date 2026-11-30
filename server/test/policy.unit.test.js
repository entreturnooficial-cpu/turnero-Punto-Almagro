import { describe, it, expect } from 'vitest';
import { refundFor, amountPaid, policyLines } from '../src/utils/refund-policy.util.js';
import { DEFAULT_SETTINGS as S } from '../src/utils/constants/settings.constants.js';

const H = (h) => h * 60;
const now = { date: '2026-11-25', min: H(10) }; // miércoles 10:00
const res = (date, payType, extra = {}) => ({
  date,
  start: H(10),
  end: H(14),
  payType,
  total: 40000,
  paid: payType === 'total' ? 40000 : 20000,
  ...extra,
});

describe('política de cancelación', () => {
  it('con 7 días o más devuelve todo, sea seña o total', () => {
    expect(refundFor(S, res('2026-12-02', 'total'), now).amount).toBe(40000); // justo 7 días
    expect(refundFor(S, res('2026-12-02', 'sena'), now).amount).toBe(20000);
    expect(refundFor(S, res('2026-12-02', 'sena'), now).rule).toBe(
      'Cancelás con 7 días o más de anticipación: se devuelve todo lo abonado.',
    );
  });

  it('con menos de 7 días: la seña no se devuelve', () => {
    const r = refundFor(S, res('2026-12-01', 'sena'), now);
    expect(r.amount).toBe(0);
    expect(r.rule).toBe('Cancelás con menos de 7 días de anticipación: la seña no se devuelve.');
  });

  it('con menos de 7 días: si pagó el total se devuelve el 50 %', () => {
    const r = refundFor(S, res('2026-12-02', 'total', { start: H(9) }), now); // 6 días y 23 h
    expect(r.amount).toBe(20000);
    expect(r.rule).toMatch(/se devuelve el 50%/);
  });

  it('si dejó seña y después pagó el saldo, cancelando tarde pierde solo la seña', () => {
    expect(refundFor(S, res('2026-11-27', 'sena', { paid: 40000 }), now).amount).toBe(20000);
  });

  it('si cancela la administración devuelve todo lo abonado', () => {
    const r = refundFor(S, res('2026-11-26', 'sena'), now, { byAdmin: true });
    expect(r).toEqual({
      amount: 20000,
      rule: 'Cancelado por la administración: se devuelve todo lo abonado.',
    });
  });

  it('sin nada abonado no hay devolución', () => {
    expect(refundFor(S, res('2026-12-20', 'total', { paid: 0 }), now).amount).toBe(0);
  });

  it('lo abonado es lo acreditado', () => {
    expect(amountPaid(res('2026-12-20', 'sena', { paid: 20000 }))).toBe(20000);
  });

  it('respeta la política configurada', () => {
    const s = { ...S, cancelDays: 3, lateRefundPct: 25 };
    expect(refundFor(s, res('2026-11-28', 'total'), now).amount).toBe(40000);
    expect(refundFor(s, res('2026-11-27', 'total'), now).amount).toBe(10000);
    expect(policyLines(s)[1]).toBe(
      'Con menos de 3 días: si dejaste seña, no se devuelve; si pagaste el total, se devuelve el 25%.',
    );
  });
});
