import { useState } from 'react';

/**
 * Lo escrito en los campos de algo que ya está guardado (saved: el texto de cada uno). Si uno cambia en otra pestaña o
 * desde el celular, se pone al día si acá no se lo tocó; lo que se está escribiendo queda como está.
 * value(campo, texto): lo que vale, porque «25.000» y «25000» son el mismo precio.
 * edit(campo) al entrar a uno, y edit(null) al salir: ahí, «no lo tocó» es que dice lo mismo que al entrar. Si puso 52000, lo
 * guardó y volvió para poner de nuevo 25000, cuando llega lo guardado no se lo pisa.
 */
export function useSyncedText(saved, value) {
  const [seen, setSeen] = useState(saved);
  const [text, setText] = useState(saved);
  const [entered, setEntered] = useState(null); // lo que decía el campo donde está el cursor
  const changed = Object.keys(saved).filter((k) => saved[k] !== seen[k]);
  if (changed.length) {
    const before = { ...seen, ...entered };
    const untouched = changed.filter((k) => value(k, text[k]) === value(k, before[k]));
    setSeen(saved);
    setText({ ...text, ...Object.fromEntries(untouched.map((k) => [k, saved[k]])) });
  }
  const edit = (k) => setEntered(k && { [k]: text[k] });
  return [text, setText, edit];
}
