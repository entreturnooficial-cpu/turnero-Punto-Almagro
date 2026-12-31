import { describe, it, expect } from 'vitest';
import { usageLines } from './usage.js';

const turno = (space, start, end, machines = []) => ({
  space,
  start,
  end,
  hours: (end - start) / 60,
  machines,
});

describe('usageLines (las horas del cartel de «Facturar»)', () => {
  it('suma por espacio y por máquina: primero los espacios y después las máquinas, cada grupo por nombre', () => {
    expect(
      usageLines([
        turno('Gabinete', 600, 690, ['Sculp']),
        turno('Consultorio 1', 480, 720, ['Sculp', 'Depilación definitiva']),
        turno('Consultorio 1', 480, 540),
      ]),
    ).toEqual([
      { label: 'Consultorio 1', minutes: 300 },
      { label: 'Gabinete', minutes: 90 },
      { label: 'equipo Depilación definitiva', minutes: 240 },
      { label: 'equipo Sculp', minutes: 330 },
    ]);
  });

  it('una máquina alquilada por horas suma las suyas, no las del turno', () => {
    expect(
      usageLines([
        { ...turno('Box 1', 480, 720), rentals: [{ name: 'Sculp', start: 600, end: 720, hours: 2 }] },
        turno('Box 1', 480, 720, ['Sculp']),
      ]),
    ).toEqual([
      { label: 'Box 1', minutes: 480 },
      { label: 'equipo Sculp', minutes: 360 },
    ]);
  });

  it('un espacio o una máquina nuevos aparecen solos, sin repetir «equipo» ni «máquina»', () => {
    expect(
      usageLines([
        turno('Box 4', 480, 540, ['Máquina de radiofrecuencia', 'Equipo láser', 'Ultracavitador']),
      ]).map((line) => line.label),
    ).toEqual(['Box 4', 'Equipo láser', 'Máquina de radiofrecuencia', 'equipo Ultracavitador']);
  });

  it('ordena «Consultorio 2» antes que «Consultorio 10» y no se cae con datos incompletos', () => {
    expect(
      usageLines([
        turno('Consultorio 10', 480, 540),
        turno('Consultorio 2', 480, 540),
        { space: '', start: 480, end: 600, machines: ['', null] },
        { space: 'Gabinete', start: 480, end: 480 },
      ]),
    ).toEqual([
      { label: 'Consultorio 2', minutes: 60 },
      { label: 'Consultorio 10', minutes: 60 },
      { label: 'Espacio', minutes: 120 },
    ]);
    expect(usageLines()).toEqual([]);
  });
});
