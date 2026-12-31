/*
 * Qué tiene un box, para mostrarlo como lista con íconos. Sale de lo que escribió la administradora en Ajustes, en una
 * oración: «Tiene camilla, mesa de arrime y luz con lupa.» Lo que no es una lista así queda como texto (notes).
 */
const LIST = /^(?:tiene|cuenta con|incluye)\s*:?\s+/i;

/** El primero que coincide: por eso la luz con lupa va antes que las otras luces. */
const ICONS = [
  [/lupa/i, 'loupe'],
  [/camilla/i, 'bed'],
  [/escritorio/i, 'desk'],
  [/banqueta|taburete/i, 'stool'],
  [/sill/i, 'chair'],
  [/mesa|carrito/i, 'trolley'],
  [/perchero/i, 'hanger'],
  [/estante|repisa|biblioteca/i, 'shelf'],
  [/aire/i, 'air'],
  [/ventilador/i, 'fan'],
  [/calefacci|estufa|calefactor/i, 'heat'],
  [/m[uú]sica|parlante/i, 'music'],
  [/luz|luces|l[aá]mpara/i, 'bulb'],
  [/lavatorio|lavamanos|pileta|bacha|agua/i, 'drop'],
];

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const iconOf = (text) => ICONS.find(([word]) => word.test(text))?.[1];

/** «luces cálidas y frías» es una sola cosa: lo de atrás es una palabra suelta que concuerda con lo de adelante. */
const together = (a, b) => !/\s/.test(b) && /\s/.test(a) && !iconOf(b) && a.slice(-2) === b.slice(-2);

/** «a, b (c, d), e y f g» → ['a', 'b (c, d)', 'e', 'f g']. */
function split(text) {
  const parts = text.split(/,\s*(?![^(]*\))/);
  const end = parts.pop().replace(/^[ye]\s+/i, '');
  const last = end.match(/^(.+?)\s+[ye]\s+(?![^(]*\))(.+)$/);
  return last && !together(last[1], last[2]) ? [...parts, last[1], last[2]] : [...parts, end];
}

/** { items: [{ text, icon }], notes: 'lo demás, como lo escribió' } */
export function equipment(desc = '') {
  const items = [];
  const notes = [];
  // Un renglón que termina en coma o en dos puntos sigue en el de abajo, salvo que ahí empiece la lista.
  const text = desc.replace(/([,:])\s*\n+\s*(?!\s|tiene|cuenta con|incluye)/gi, '$1 ');
  for (const sentence of text.split(/\.(?:\s+|$)|\n+/)) {
    const said = sentence.trim();
    if (!said) continue;
    if (LIST.test(said)) items.push(...split(said.replace(LIST, '')).filter(Boolean));
    else notes.push(`${said}.`);
  }
  const list = items.map((text) => ({ text: capital(text), icon: iconOf(text) ?? 'check' }));
  return {
    // La camilla va primera: es lo que más se busca, y en el celular entran pocas cosas.
    items: list.sort((a, b) => (b.icon === 'bed') - (a.icon === 'bed')),
    notes: notes.join(' '),
  };
}
