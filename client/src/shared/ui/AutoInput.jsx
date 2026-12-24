import { useEffect, useRef, useState } from 'react';

/**
 * Un campo que se guarda solo al salir, con Enter o si la pantalla se cierra mientras se escribe. Mientras no se toca,
 * muestra lo guardado. parse devuelve undefined si lo escrito no sirve: queda lo que estaba.
 */
export function AutoInput({ value, onSave, parse = (v) => v.trim(), ...props }) {
  const [draft, setDraft] = useState(null);
  function commit() {
    if (draft === null) return;
    const next = parse(draft);
    setDraft(null);
    if (next !== undefined && next !== value) onSave(next);
  }
  const pending = useRef(commit);
  useEffect(() => {
    pending.current = commit;
  });
  useEffect(() => () => pending.current(), []);
  return (
    <input
      {...props}
      value={draft ?? value ?? ''}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        e.currentTarget.blur();
      }}
    />
  );
}
