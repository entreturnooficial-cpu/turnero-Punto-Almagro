import { useId } from 'react';

/** Elegir una opción entre pocas, a la vista: options es [[valor, texto], …]. */
export function Seg({ label, name, options, value, onChange }) {
  const labelId = useId();
  return (
    <div className="field">
      <span id={labelId}>{label}</span>
      <div className="seg wide" role="radiogroup" aria-labelledby={labelId}>
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
