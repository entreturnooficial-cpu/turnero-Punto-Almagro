/**
 * El número como lo pide WhatsApp para un link: 54, 9, el código de área y el número, sin el 0 ni el 15 (13 cifras). Se
 * puede escribir como sea: «11 2345-6789», «011 15 2345-6789», «+54 9 11 2345-6789». null si no es un número de acá.
 */
export function waNumber(text) {
  const digits = String(text ?? '').replace(/\D/g, '');
  let n = digits.replace(/^0+/, '').replace(/^54/, '').replace(/^9/, '').replace(/^0+/, '');
  if (n.length === 10) n = n.replace(/^15/, '11'); // «15 2345-6789», como se dice en Capital
  if (n.length === 12) n = n.replace(/^(\d{2,4}?)15/, '$1');
  return /^(11|[23]\d)\d{8}$/.test(n) ? `549${n}` : null;
}

/** El link que abre el chat con ese número (el de waNumber) y el mensaje ya empezado. */
export const waLink = (number, text) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
