/** Sin tildes ni mayúsculas. */
const plain = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

/** ¿Está en el texto cada palabra de lo que se busca? En cualquier orden, sin importar tildes ni mayúsculas. */
export function matches(text, wanted) {
  const where = plain(text);
  return plain(wanted)
    .split(/\s+/)
    .every((word) => where.includes(word));
}
