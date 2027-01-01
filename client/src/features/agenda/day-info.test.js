import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayInfo } from './utils/day-info.js';

const day = (...items) => ({ date: '2027-01-04', boxes: { a: items } });
const turn = (kind, from, extra) => ({ kind, start: from * 60, end: (from + 4) * 60, ...extra });

describe('cómo viene un día', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-04T17:00:00-03:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('cuando el último turno ya empezó y no lo tomó nadie, está terminado y no completo', () => {
    const gone = [turn('libre', 8, { past: true }), turn('libre', 12, { past: true })];
    expect(dayInfo(day(...gone, turn('libre', 16, { past: true }))).text).toBe('Terminado');
    expect(dayInfo(day(...gone, turn('reserva', 16))).text).toBe('Completo'); // está viniendo alguien
  });
});
