import { describe, it, expect } from 'vitest';
import { isAmount, parseAmount } from './amount.js';

describe('un monto escrito a mano', () => {
  it.each([
    ['25000', 25000],
    ['25.000', 25000],
    [' $ 1.250.000 ', 1250000],
    ['0', 0],
  ])('«%s» es %d', (text, amount) => expect(parseAmount(text)).toBe(amount));

  it.each(['25.00', '25.0000', '2.5000', '.000', '25,000', '25000,50', '-5', '1e5', 'veinte'])(
    '«%s» no se adivina: se avisa',
    (text) => expect(isAmount(parseAmount(text))).toBe(false),
  );

  it('vacío no es un monto', () => expect(parseAmount('  ')).toBeNull());
});
