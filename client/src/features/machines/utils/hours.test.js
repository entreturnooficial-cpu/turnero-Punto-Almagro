import { describe, it, expect } from 'vitest';
import { pickHours, splitHours } from './hours.js';

const at = (hour) => hour * 60;
const span = (from, to) => ({ start: at(from), end: at(to) });
const turn = (over) => splitHours({ ...span(8, 12), ...over });

describe('splitHours', () => {
  it('parte el turno de a una hora y dice cómo está cada una', () => {
    const hours = turn({ busy: [span(9, 10)], mine: [span(11, 12)], passed: at(8) + 5 });
    expect(hours.map((h) => h.state)).toEqual(['past', 'busy', 'free', 'mine']);
  });

  it('si el turno no es de horas enteras, la última es más corta', () => {
    expect(splitHours({ start: at(8), end: at(9) + 30 }).map((h) => h.end - h.start)).toEqual([60, 30]);
  });
});

describe('pickHours', () => {
  it('se estira hasta la hora que toca, para los dos lados, y al repetir se saca', () => {
    const hours = turn();
    let picked = pickHours(hours, null, hours[1]);
    expect(picked).toEqual(span(9, 10));
    picked = pickHours(hours, picked, hours[3]);
    expect(picked).toEqual(span(9, 12));
    expect(pickHours(hours, picked, hours[0])).toEqual(span(8, 12));
    // Tocar una de las elegidas empieza de nuevo desde ahí, y otra vez la misma la saca.
    picked = pickHours(hours, picked, hours[2]);
    expect(picked).toEqual(span(10, 11));
    expect(pickHours(hours, picked, hours[2])).toBeNull();
  });

  it('no salta por encima de una hora ocupada', () => {
    const hours = turn({ busy: [span(9, 10)] });
    expect(pickHours(hours, span(8, 9), hours[2])).toEqual(span(10, 11));
  });

  it('elige de una el mínimo, para atrás si para adelante no entra', () => {
    const hours = turn();
    expect(pickHours(hours, null, hours[0], 120)).toEqual(span(8, 10));
    const last = pickHours(hours, null, hours[3], 120);
    expect(last).toEqual(span(10, 12));
    expect(pickHours(hours, last, hours[3], 120)).toBeNull();
    // Si el mínimo no entra en ningún lado, queda la hora sola y la ventana avisa.
    const tight = turn({ busy: [span(8, 9), span(10, 12)] });
    expect(pickHours(tight, null, tight[1], 120)).toEqual(span(9, 10));
  });
});
