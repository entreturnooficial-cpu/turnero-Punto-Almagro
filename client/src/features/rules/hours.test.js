import { describe, it, expect } from 'vitest';
import { hourBlocks, pickHours } from './utils/hours.js';

const H = (h) => h * 60;
const at = (from, to) => ({ start: H(from), end: H(to) });

describe('horas de un turno para alquilar una máquina', () => {
  it('parte el turno de a una hora y dice cuáles se pueden elegir', () => {
    const blocks = hourBlocks({ ...at(8, 12), busy: [at(9, 10)], mine: [at(11, 12)] });
    expect(blocks.map((b) => b.state)).toEqual(['free', 'busy', 'free', 'mine']);
    expect(blocks[0]).toMatchObject(at(8, 9));
    // Un turno de dos horas y media termina con un pedazo de media hora; lo que ya pasó no se elige.
    const short = hourBlocks({ start: H(8), end: H(10) + 30, passed: H(8) + 20 });
    expect(short.map((b) => [b.end - b.start, b.state])).toEqual([
      [60, 'past'],
      [60, 'free'],
      [30, 'free'],
    ]);
  });

  it('las horas elegidas son siempre seguidas y libres', () => {
    const blocks = hourBlocks(at(8, 12));
    const one = pickHours(blocks, null, blocks[2]);
    expect(one).toEqual(at(10, 11));
    expect(pickHours(blocks, one, blocks[3])).toEqual(at(10, 12)); // estira
    expect(pickHours(blocks, one, blocks[0])).toEqual(at(8, 11)); // y toma lo del medio
    expect(pickHours(blocks, at(8, 12), blocks[1])).toEqual(at(9, 10)); // toca una elegida: empieza de nuevo
    expect(pickHours(blocks, one, blocks[2])).toBeNull(); // toca la única: la saca
    const taken = hourBlocks({ ...at(8, 12), busy: [at(9, 10)] });
    expect(pickHours(taken, at(8, 9), taken[2])).toEqual(at(10, 11)); // no salta por encima de una ocupada
  });

  it('con un mínimo, completa las horas para el lado que haya lugar', () => {
    const blocks = hourBlocks(at(8, 12));
    expect(pickHours(blocks, null, blocks[0], 120)).toEqual(at(8, 10));
    expect(pickHours(blocks, null, blocks[3], 120)).toEqual(at(10, 12));
    const tight = hourBlocks({ ...at(8, 12), busy: [at(9, 12)] });
    expect(pickHours(tight, null, tight[0], 120)).toEqual(at(8, 9)); // no entra: la pantalla avisa
  });
});
