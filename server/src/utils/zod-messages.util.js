/*
 * Lo que se contesta cuando un dato no pasa la validación y su campo no tiene un texto propio: zod los trae en inglés
 * («Too big: expected number to be <=60»). Lo usa el middleware validate, así vale para toda la API.
 */
const many = (n) => Number(n).toLocaleString('es-AR');
const WHAT = 'Hay un dato que no es válido';

export function spanishMessage(issue) {
  const text = issue.origin === 'string';
  const list = issue.origin === 'array';
  switch (issue.code) {
    case 'invalid_type':
      if (issue.expected === 'int') return `${WHAT}: tiene que ser un número entero.`;
      return issue.input === undefined ? 'Falta completar un dato.' : `${WHAT}.`;
    case 'too_big':
      if (text) return `Hay un texto demasiado largo: entran hasta ${many(issue.maximum)} letras.`;
      if (list) return `Elegiste demasiadas opciones: pueden ser hasta ${many(issue.maximum)}.`;
      return `Hay un número demasiado grande: puede ser hasta ${many(issue.maximum)}.`;
    case 'too_small':
      if (text) return issue.minimum > 1 ? 'Hay un texto demasiado corto.' : 'Falta completar un dato.';
      if (list) return 'Falta elegir al menos una opción.';
      return `Hay un número demasiado chico: tiene que ser ${many(issue.minimum)} o más.`;
    case 'invalid_value':
      return 'Esa opción no es válida.';
    case 'unrecognized_keys':
      return 'La página cambió desde que la abriste: recargala y probá de nuevo.';
    default:
      return `${WHAT}.`;
  }
}
