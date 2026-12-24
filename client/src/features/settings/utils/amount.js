/**
 * Monto escrito como texto: acepta "280000", "280.000" y "$ 280.000" (los puntos de miles no se
 * confunden con decimales, y nada se borra solo). Vacío = null; mal escrito = NaN.
 */
export function parseAmount(text) {
  const t = text.trim().replace(/^\$\s*/, '');
  if (t === '') return null;
  return Number(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
}

export const isAmount = (n) => Number.isInteger(n) && n >= 0;
