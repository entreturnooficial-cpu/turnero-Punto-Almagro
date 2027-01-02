import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitScopes } from './utils/wait-scopes.js';

// Hoy es el miércoles 30/12/2026 a las 10:00 (hora de Argentina).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T13:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const box = { id: 'b1', name: 'Gabinete' };
const busy = (start, more = {}) => ({ kind: 'ocupado', start: start * 60, end: start * 60 + 240, ...more });
const free = (start) => ({ kind: 'libre', start: start * 60, end: start * 60 + 240, past: false });
/** La agenda que se está mirando: { [fecha]: turnos }. */
const agenda = (days) => ({
  days: Object.entries(days).map(([date, items]) => ({ date, boxes: { b1: items } })),
});
const slot = (date, start, waiting) => ({ box, date, start: start * 60, end: start * 60 + 240, waiting });
const texts = (...args) => waitScopes(...args).map((o) => `${o.scope}: ${o.title} · ${o.text}`);

describe('a qué se puede anotar al tocar un horario ocupado', () => {
  it('ese, los de ese día y los de esa semana, con cuántos son y de qué día a qué día', () => {
    const week = agenda({
      '2027-01-11': [busy(8), free(12), free(16)],
      '2027-01-12': [busy(8), busy(12), free(16)],
      '2027-01-13': [free(8)],
      '2027-01-15': [busy(16)],
      '2027-01-17': [],
    });
    expect(texts(week, slot('2027-01-12', 8))).toEqual([
      'turno: Solo ese horario · Martes 12 de enero, de 08:00 a 12:00',
      'dia: Cualquiera de ese día · Martes 12 de enero: 2\u00a0horarios',
      'semana: Cualquiera de esa semana · Del lunes 11 al viernes 15: 4\u00a0horarios',
    ]);
  });

  it('una semana de dos meses dice los dos', () => {
    const week = agenda({ '2026-12-31': [busy(8)], '2027-01-02': [busy(8)] });
    expect(texts(week, slot('2026-12-31', 8))[1]).toBe(
      'semana: Cualquiera de esa semana · Del jueves 31 de diciembre al sábado 2 de enero: 2\u00a0horarios',
    );
  });

  it('solo ofrece lo que suma: sin otros, es ese y nada más', () => {
    const scopes = (days, s) => waitScopes(agenda(days), s).map((o) => o.scope);
    const [TUE, THU] = ['2027-01-12', '2027-01-14'];
    expect(scopes({ [TUE]: [busy(8), free(12)], [THU]: [free(8)] }, slot(TUE, 8))).toEqual(['turno']);
    expect(scopes({ [TUE]: [busy(8), busy(12)], [THU]: [free(8)] }, slot(TUE, 8))).toEqual(['turno', 'dia']);
    expect(scopes({ [TUE]: [busy(8)], [THU]: [busy(8)] }, slot(TUE, 8))).toEqual(['turno', 'semana']);
  });

  it('no cuentan los que ya empezaron, los suyos ni los de otra semana', () => {
    const mine = { kind: 'reserva', mine: true, start: 960, end: 1200 };
    const days = {
      '2026-12-29': [busy(8), busy(12)], // ayer
      '2026-12-30': [busy(8), busy(12), mine], // hoy: el de las 8 ya empezó
      '2026-12-31': [busy(8)],
      '2027-01-04': [busy(8), busy(12)], // la que viene
    };
    expect(texts(agenda(days), slot('2026-12-30', 12)).slice(1)).toEqual([
      'semana: Cualquiera de esa semana · Del miércoles 30 al jueves 31: 2\u00a0horarios',
    ]);
  });

  it('para salir, solo los que está esperando', () => {
    const wait = { waiting: true };
    const week = agenda({
      '2027-01-12': [busy(8, wait), busy(12, wait), busy(16)],
      '2027-01-14': [busy(8, wait), busy(12)],
    });
    expect(texts(week, slot('2027-01-12', 8, true)).slice(1)).toEqual([
      'dia: Los de ese día · Martes 12 de enero: 2\u00a0horarios',
      'semana: Los de esa semana · Del martes 12 al jueves 14: 3\u00a0horarios',
    ]);
    const alone = agenda({ '2027-01-12': [busy(8, wait), busy(12)] });
    expect(waitScopes(alone, slot('2027-01-12', 8, true))).toHaveLength(1);
  });
});
