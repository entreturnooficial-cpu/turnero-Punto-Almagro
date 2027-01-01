import { useState } from 'react';

/**
 * Lo escrito en los campos de algo que ya está guardado (saved: el texto de cada uno). Si uno cambia en otra pestaña o
 * desde el celular, se pone al día si acá no se lo tocó; lo que se está escribiendo queda como está.
 * value(campo, texto): lo que vale, porque «25.000» y «25000» son el mismo precio.
 */
export function useSyncedText(saved, value) {
  const [seen, setSeen] = useState(saved);
  const [text, setText] = useState(saved);
  const changed = Object.keys(saved).filter((k) => saved[k] !== seen[k]);
  if (changed.length) {
    const untouched = changed.filter((k) => value(k, text[k]) === value(k, seen[k]));
    setSeen(saved);
    setText({ ...text, ...Object.fromEntries(untouched.map((k) => [k, saved[k]])) });
  }
  return [text, setText];
}
