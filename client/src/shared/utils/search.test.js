import { describe, it, expect } from 'vitest';
import { matches } from './search.js';

describe('buscar por nombre', () => {
  it.each([
    ['sin tildes ni mayúsculas', 'Inés Muñoz', 'INES munoz', true],
    ['con las tildes en lo que se busca', 'Ines Munoz', 'inés muñoz', true],
    ['en cualquier orden y con espacios de más', 'Lic. Laura Gómez', '  gomez   laura ', true],
    ['una parte de cada palabra', 'Laura Gómez', 'lau go', true],
    ['tienen que estar todas', 'Laura Gómez', 'laura ruiz', false],
    ['sin nada escrito, todos', 'Laura Gómez', '  ', true],
    ['aunque no tenga nombre', undefined, 'laura', false],
  ])('%s', (_how, text, wanted, found) => {
    expect(matches(text, wanted)).toBe(found);
  });
});
