import { describe, it, expect } from 'vitest';
import { machineRefundFor, policyLines, refundFor } from '../src/utils/refund-policy.util.js';
import { DEFAULT_SETTINGS } from '../src/utils/constants/settings.constants.js';

/* Los textos de la política con cualquier número de los Ajustes: «1 día», nada de «0 días» ni de «se devuelve el 0%». */
const H = (h) => h * 60;
const now = { date: '2026-11-25', min: H(10) };
const turn = (date, over) => ({
  date,
  start: H(10),
  end: H(14),
  payType: 'total',
  total: 40000,
  paid: 40000,
  deposit: 20000,
  payments: [],
  ...over,
});
const settings = (over) => ({ ...DEFAULT_SETTINGS, ...over });
const ruleOf = (s, date, over) => refundFor(settings(s), turn(date, over), now).rule;

describe('las palabras de la política', () => {
  it('con un día de anticipación, en singular', () => {
    expect(policyLines(settings({ cancelDays: 1 }))).toEqual([
      'Con 1 día o más de anticipación: se devuelve todo lo abonado (seña o total).',
      'Con menos de 1 día: si dejaste seña, no se devuelve; si pagaste el total, se devuelve el 50%.',
    ]);
    expect(ruleOf({ cancelDays: 1 }, '2026-11-26')).toMatch(/^Cancelás con 1 día o más de anticipación:/);
    const late = machineRefundFor(settings({ cancelDays: 1 }), turn('2026-11-25'), { amount: 1 }, now);
    expect(late.rule).toMatch(/^Falta menos de 1 día para el turno: el equipo ya no se puede quitar\./);
  });

  it('con cero, hasta que empieza el turno: un renglón solo', () => {
    expect(policyLines(settings({ cancelDays: 0, depositNonRefundable: true }))).toEqual([
      'La seña (el 50% de cada turno) no se devuelve en ningún caso, aunque pagues el total.',
      'Hasta que empieza el turno: se devuelve todo lo demás que hayas pagado.',
    ]);
    expect(ruleOf({ cancelDays: 0 }, '2026-11-25')).toBe(
      'Cancelás antes de que empiece el turno: se devuelve todo lo abonado.',
    );
  });

  it('si con poca anticipación no vuelve nada, lo dice así', () => {
    const none = { lateRefundPct: 0 };
    expect(policyLines(settings({ ...none, depositFrom: null }))[1]).toBe(
      'Con menos de 7 días: no se devuelve nada.',
    );
    expect(policyLines(settings({ ...none, depositNonRefundable: true }))[2]).toBe(
      'Con menos de 7 días: de lo que pagaste además de la seña, no se devuelve nada.',
    );
    for (const s of [none, { ...none, depositNonRefundable: true }, { ...none, depositFrom: null }])
      expect(ruleOf(s, '2026-11-26')).toBe(
        'Cancelás con menos de 7 días de anticipación: no se devuelve nada.',
      );
    // Dejó seña y después pagó el saldo: ahí sí vuelve una parte.
    expect(ruleOf(none, '2026-11-26', { payType: 'sena' })).toMatch(/: la seña no se devuelve\.$/);
  });

  it('con cualquier combinación de Ajustes no queda ninguna frase rara', () => {
    const wrong = /\b1 días|\b0 días?|\b0%|undefined|NaN/;
    for (const cancelDays of [0, 1, 2, 7])
      for (const lateRefundPct of [0, 50, 100])
        for (const depositFrom of [null, 1, 4])
          for (const depositNonRefundable of [true, false]) {
            const s = settings({ cancelDays, lateRefundPct, depositFrom, depositNonRefundable });
            // En término, tarde, y contando desde una fecha de antes que ya pasó.
            const turns = [
              turn('2026-12-20'),
              turn('2026-11-25'),
              turn('2026-12-20', { policyFrom: { date: '2026-11-20', start: H(8) } }),
              turn('2026-11-25', { payType: 'sena' }),
            ];
            const rules = turns.flatMap((r) => [
              refundFor(s, r, now).rule,
              machineRefundFor(s, r, { amount: 1 }, now).rule,
            ]);
            for (const text of [...policyLines(s), ...rules]) expect(text).not.toMatch(wrong);
          }
  });
});
