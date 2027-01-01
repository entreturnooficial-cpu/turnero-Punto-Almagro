import { describe, it, expect } from 'vitest';
import { policyLines } from '../settings/index.js';
import { policyLines as apiLines } from '../../../../server/src/utils/refund-policy.util.js';

/* La política de cancelación: lo que lee antes de reservar y lo que le contesta la API al cancelar dicen lo mismo. */
const base = {
  depositPct: 50,
  cancelDays: 7,
  lateRefundPct: 50,
  depositFrom: 1,
  depositNonRefundable: false,
};

describe('la política de cancelación', () => {
  it('está en singular con un día, y en un renglón con cero', () => {
    expect(policyLines({ ...base, cancelDays: 1 })).toEqual([
      'Con 1 día o más de anticipación: se devuelve todo lo abonado (seña o total).',
      'Con menos de 1 día: si dejaste seña, no se devuelve; si pagaste el total, se devuelve el 50%.',
    ]);
    expect(policyLines({ ...base, cancelDays: 0, depositFrom: null })).toEqual([
      'Hasta que empieza el turno: se devuelve todo lo abonado.',
    ]);
  });

  it('si no se devuelve nada, lo dice así', () => {
    const none = { ...base, lateRefundPct: 0, depositNonRefundable: true };
    expect(policyLines(none)[2]).toBe(
      'Con menos de 7 días: de lo que pagaste además de la seña, no se devuelve nada.',
    );
  });

  it('usa las mismas palabras que la API, con cualquier número de los Ajustes', () => {
    for (const cancelDays of [0, 1, 7])
      for (const lateRefundPct of [0, 50, 100])
        for (const depositFrom of [null, 1, 4])
          for (const depositNonRefundable of [true, false]) {
            const s = { ...base, cancelDays, lateRefundPct, depositFrom, depositNonRefundable };
            expect(policyLines(s)).toEqual(apiLines(s));
          }
  });
});
