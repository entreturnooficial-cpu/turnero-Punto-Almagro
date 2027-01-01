/** CUIT/CUIL con su dígito verificador (11 números; se aceptan guiones y espacios). Igual que en la API. */
export function isValidCuit(value) {
  const c = String(value ?? '').replace(/[\s-]/g, '');
  if (!/^\d{11}$/.test(c) || /^0+$/.test(c)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(c[i]), 0);
  let check = 11 - (sum % 11);
  if (check === 11) check = 0;
  if (check === 10) return false;
  return check === Number(c[10]);
}

/** "20-12345678-6" */
export function formatCuit(value) {
  const c = String(value ?? '').replace(/\D/g, '');
  return c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : value;
}

/** Condiciones frente al IVA (las mismas que acepta la API). */
export const IVA_OPTIONS = [
  ['monotributo', 'Monotributista'],
  ['responsable_inscripto', 'Responsable inscripta'],
  ['exento', 'Exenta'],
  ['consumidor_final', 'Consumidora final'],
];
