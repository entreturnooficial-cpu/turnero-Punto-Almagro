import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, TODAY, agendaFor } from '../../test/fixtures.js';
import { adminAgendaFor } from '../../test/admin-fixtures.js';
import { boxStyle } from '../boxes/index.js';
import { onlyBox, outlook } from './utils/one-box.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026, 10:00
});
afterEach(() => vi.useRealTimers());

const range = (from, to) => new URLSearchParams({ from, to });
const agenda = agendaFor(range(TODAY, '2026-12-08'));

describe('un solo box', () => {
  it('deja nada más que ese consultorio, con su color', () => {
    const one = onlyBox(agenda, 'b2');
    expect(one.boxes.map((b) => b.name)).toEqual(['Box 2']);
    expect(one.days.every((d) => Object.keys(d.boxes).join() === 'b2')).toBe(true);
    expect(boxStyle(one.boxes, 'b2')).toEqual(boxStyle(agenda.boxes, 'b2'));
    expect(onlyBox(undefined, 'b2')).toBeUndefined();
    expect(onlyBox(agenda, 'otro').boxes).toEqual([]);
  });

  it('cuenta los turnos libres de cada día y dice cuál es el primero', () => {
    const { days, free, next } = outlook(agenda, 'b2');
    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ date: TODAY, free: 1, total: 3 });
    expect(days[4]).toMatchObject({ date: '2026-11-29', closed: true, text: 'Cerrado' });
    expect(free).toBe(1 + 3 * 5);
    expect(next).toMatchObject({ date: TODAY, start: 960, end: 1200 });
  });

  it('lo que ya pasó o todavía no se puede reservar no es el próximo libre', () => {
    const full = structuredClone(agenda);
    for (const d of full.days)
      for (const it of d.boxes.b1)
        if (it.kind === 'libre') it[d.date < '2026-12-01' ? 'past' : 'locked'] = true;
    expect(outlook(full, 'b1').next).toBeNull();
    expect(outlook(undefined, 'b1')).toBeNull();
  });

  it('para la administradora, la primera reserva que no terminó', () => {
    const { booked } = outlook(adminAgendaFor(range(TODAY, '2026-12-08')), 'b1');
    expect(booked).toMatchObject({ date: TODAY, start: 480 });
    expect(booked.reservation.tenant.name).toBe('Laura Gómez');
  });
});
