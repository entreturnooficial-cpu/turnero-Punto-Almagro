import { describe, it, expect } from 'vitest';
import {
  localNow,
  addDays,
  startOfWeek,
  range,
  shortRange,
  hoursLabel,
  relDays,
  money,
  fmtDate,
  fmtDateShort,
  fmtWeek,
  isPast,
  strToMin,
} from './format.js';

describe('format (fechas y plata, como la demo)', () => {
  it('toma la fecha y hora de Argentina', () => {
    expect(localNow(new Date('2026-11-26T01:30:00Z'))).toEqual({ date: '2026-11-25', min: 22 * 60 + 30 });
  });

  it('suma días y calcula la semana de lunes a domingo', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23');
  });

  it('formatea horas, rangos y duraciones', () => {
    expect(range(480, 720)).toBe('08:00 a 12:00');
    expect(shortRange(480, 870)).toBe('8 a 14:30 h');
    expect(hoursLabel(240)).toBe('4 horas');
    expect(hoursLabel(90)).toBe('1 h 30 min');
    expect(strToMin('14:30')).toBe(870);
  });

  it('formatea fechas y semanas', () => {
    expect(fmtDate('2026-11-25')).toBe('Miércoles 25 de noviembre');
    expect(fmtDateShort('2026-11-25')).toBe('Mié 25/11');
    expect(fmtWeek('2026-11-23')).toBe('23 al 29 de noviembre');
    expect(fmtWeek('2026-11-30')).toBe('30 de noviembre al 6 de diciembre');
    expect(relDays('2026-11-26', '2026-11-25')).toBe('Mañana');
  });

  it('formatea plata en pesos y sabe si un horario ya pasó', () => {
    expect(money(40000)).toBe('$40.000');
    const now = { date: '2026-11-25', min: 600 };
    expect(isPast('2026-11-25', 480, now)).toBe(true);
    expect(isPast('2026-11-25', 720, now)).toBe(false);
  });
});
