/** CUIT/CUIL con su dígito verificador (11 números; se aceptan guiones y espacios). */
export function normalizeCuit(value) {
  return String(value ?? '').replace(/[\s-]/g, '');
}

export function isValidCuit(value) {
  const c = normalizeCuit(value);
  if (!/^\d{11}$/.test(c) || /^0+$/.test(c)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(c[i]), 0);
  let check = 11 - (sum % 11);
  if (check === 11) check = 0;
  if (check === 10) return false;
  return check === Number(c[10]);
}

export const IVA_CONDITIONS = ['monotributo', 'responsable_inscripto', 'exento', 'consumidor_final'];
export const IVA_LABELS = {
  monotributo: 'Monotributista',
  responsable_inscripto: 'Responsable inscripta',
  exento: 'Exenta',
  consumidor_final: 'Consumidora final',
};
