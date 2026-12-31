import { describe, it, expect } from 'vitest';
import { equipment } from './utils/equipment.js';

const texts = (desc) => equipment(desc).items.map((i) => i.text);

describe('qué tiene un consultorio', () => {
  it('pasa la oración a una lista, sin partir lo que va entre paréntesis ni «cálidas y frías»', () => {
    expect(
      texts(
        'Tiene aire acondicionado frío/calor, escritorio, camilla, música funcional (suave, se puede apagar) y luces cálidas y frías.',
      ),
    ).toEqual([
      'Camilla', // va primera: es lo que más se busca
      'Aire acondicionado frío/calor',
      'Escritorio',
      'Música funcional (suave, se puede apagar)',
      'Luces cálidas y frías',
    ]);
  });

  it('también con dos puntos, y con un renglón para cada cosa', () => {
    const list = ['Camilla', 'Escritorio', 'Silla'];
    expect(texts('Tiene: camilla, escritorio y silla.')).toEqual(list);
    expect(texts('Tiene camilla,\nescritorio,\n silla')).toEqual(list);
    expect(texts('Tiene:\ncamilla, escritorio y silla.')).toEqual(list);
    expect(texts('Equipamiento:\nTiene camilla, escritorio y silla.')).toEqual(list);
    expect(equipment('Es amplio.\nTiene camilla, escritorio y silla.')).toMatchObject({
      notes: 'Es amplio.',
    });
  });

  it('la «y» de adentro de un paréntesis no corta', () => {
    expect(texts('Tiene camilla y música funcional (suave y regulable).')).toEqual([
      'Camilla',
      'Música funcional (suave y regulable)',
    ]);
    expect(texts('Tiene camilla, baño (con ducha y bidet).')).toEqual([
      'Camilla',
      'Baño (con ducha y bidet)',
    ]);
    expect(texts('Tiene camilla, baño (con ducha y bidet) y luz (blanca).')).toEqual([
      'Camilla',
      'Baño (con ducha y bidet)',
      'Luz (blanca)',
    ]);
  });

  it('una «y» que une dos palabras de lo mismo no corta; una que sobra se saca', () => {
    expect(texts('Tiene camilla, escritorio, luces cálidas y frías.')).toEqual([
      'Camilla',
      'Escritorio',
      'Luces cálidas y frías',
    ]);
    expect(texts('Tiene camilla, escritorio, y luz.')).toEqual(['Camilla', 'Escritorio', 'Luz']);
  });

  it('cada cosa lleva su ícono; lo que no conoce, un tilde', () => {
    expect(
      equipment('Tiene camilla, luz con lupa, luces cálidas, ventilador de techo y autoclave.').items.map(
        (i) => i.icon,
      ),
    ).toEqual(['bed', 'loupe', 'bulb', 'fan', 'check']);
  });

  it('lo que no es una lista queda como texto', () => {
    expect(equipment('Es amplio, luminoso y da a la calle. Tiene camilla y escritorio.')).toEqual({
      items: [
        { text: 'Camilla', icon: 'bed' },
        { text: 'Escritorio', icon: 'desk' },
      ],
      notes: 'Es amplio, luminoso y da a la calle.',
    });
    expect(equipment('Tiene camilla.').items).toHaveLength(1);
    expect(equipment('')).toEqual({ items: [], notes: '' });
    expect(equipment(undefined)).toEqual({ items: [], notes: '' });
  });
});
