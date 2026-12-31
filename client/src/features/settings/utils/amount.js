/**
 * Monto escrito como texto: acepta "280000", "280.000" y "$ 280.000". Vacío = null. Cualquier otra cosa = NaN, también un
 * punto mal puesto: "25.00" no son $ 25 (le falta un cero a "25.000"), y se avisa en vez de adivinar.
 */
export function parseAmount(text) {
  const t = text.trim().replace(/^\$\s*/, '');
  if (t === '') return null;
  return /^(\d+|\d{1,3}(\.\d{3})+)$/.test(t) ? Number(t.replaceAll('.', '')) : NaN;
}

export const isAmount = (n) => Number.isInteger(n) && n >= 0;
