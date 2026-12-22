import { describe, it, expect } from 'vitest';
import { slotState } from './hooks/useAgenda.js';

const day = (items) => ({ date: '2026-12-24', open: true, boxes: { b1: items } });
const H = (h) => h * 60;

describe('slotState: cómo está un horario en un día (para «Agregar días» y las semanas)', () => {
  it('libre, ocupado, tuyo o no se puede reservar', () => {
    expect(slotState(undefined, 'b1', H(8), H(12))).toBeUndefined();
    const libre = { kind: 'libre', start: H(8), end: H(12), past: false };
    expect(slotState(day([libre]), 'b1', H(8), H(12))).toBe('libre');
    expect(slotState(day([{ ...libre, past: true }]), 'b1', H(8), H(12))).toBe('no');
    // Más adelante de las semanas que se pueden reservar.
    expect(slotState(day([{ ...libre, locked: true }]), 'b1', H(8), H(12))).toBe('no');
    expect(slotState(day([{ kind: 'ocupado', start: H(8), end: H(12) }]), 'b1', H(8), H(12))).toBe('ocupado');
    expect(
      slotState(day([{ kind: 'reserva', mine: true, start: H(8), end: H(12) }]), 'b1', H(8), H(12)),
    ).toBe('tuyo');
  });

  it('un bloque tomado más largo que tapa el horario cuenta como ocupado', () => {
    const items = [
      { kind: 'ocupado', start: H(8), end: H(14) },
      { kind: 'libre', start: H(14), end: H(16), past: false, extra: true },
      { kind: 'libre', start: H(16), end: H(20), past: false },
    ];
    expect(slotState(day(items), 'b1', H(8), H(12))).toBe('ocupado');
    expect(slotState(day(items), 'b1', H(12), H(16))).toBe('ocupado');
    expect(slotState(day(items), 'b1', H(16), H(20))).toBe('libre');
  });

  it('cerrado o sin ese horario: no se puede reservar', () => {
    expect(slotState(day([]), 'b1', H(8), H(12))).toBe('no');
    expect(
      slotState(day([{ kind: 'libre', start: H(10), end: H(14), past: false }]), 'b1', H(8), H(12)),
    ).toBe('no');
  });
});
