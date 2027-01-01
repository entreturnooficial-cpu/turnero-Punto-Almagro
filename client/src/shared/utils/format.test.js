import { describe, it, expect } from 'vitest';
import {
  daysText,
  firstName,
  localNow,
  addDays,
  addMonths,
  daysBetween,
  monthRange,
  startOfWeek,
  range,
  shortRange,
  hoursLabel,
  relDays,
  money,
  fmtDate,
  fmtDateShort,
  fmtMonth,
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

  it('un mes se ve en semanas enteras y nunca pasa de los 42 días que entrega la API', () => {
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-01');
    expect(monthRange('2026-11-25')).toEqual({ from: '2026-10-26', to: '2026-12-06' });
    for (let n = 0; n < 48; n++) {
      const { from, to } = monthRange(addMonths('2026-01-31', n));
      const days = daysBetween(from, to) + 1;
      expect(days % 7).toBe(0);
      expect(days).toBeLessThanOrEqual(42);
    }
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
    expect(fmtMonth('2027-01-14')).toBe('Enero de 2027');
    expect(relDays('2026-11-26', '2026-11-25')).toBe('Mañana');
  });

  it('el nombre para saludar va sin el título', () => {
    const names = [
      'Laura Gómez',
      'Lic. Laura Gómez',
      'Dra Laura',
      ' dra.  Lic. Laura Paz',
      'Klga. Laura',
      'Laura',
    ];
    for (const name of names) expect(firstName(name)).toBe('Laura');
    expect(firstName('Drago Milic')).toBe('Drago'); // empieza igual, pero no es un título
    expect(firstName('Dra.')).toBe('Dra.');
    expect(firstName(undefined)).toBe('');
    expect([1, 7].map(daysText)).toEqual(['1 día', '7 días']);
  });

  it('formatea plata en pesos y sabe si un horario ya pasó', () => {
    expect(money(40000)).toBe('$40.000');
    const now = { date: '2026-11-25', min: 600 };
    expect(isPast('2026-11-25', 480, now)).toBe(true);
    expect(isPast('2026-11-25', 720, now)).toBe(false);
  });
});
