import { useId } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { DOMAIN, cleanAddress } from '../address.js';

/** Lo que se dice abajo mientras la escribe. */
function Status({ value, status, onType }) {
  if (status?.free) {
    return (
      <span className="alta-libre">
        <Icon name="check" size={16} /> Está libre.
      </span>
    );
  }
  if (status) {
    return (
      <span className="alta-ocupada">
        {status.message}{' '}
        {status.similar && (
          <button type="button" className="link-btn" onClick={() => onType(status.similar)}>
            Usar {status.similar}
          </button>
        )}
      </span>
    );
  }
  return value.length > 1 ? 'Mirando si está libre…' : 'Escribí al menos 2 letras.';
}

/** La dirección de la página: «consultorio-sur» y al lado .entreturno.com.ar. status: lo que contesta useAddress. */
export function AddressField({ value, status, onType }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Dirección de tu página</label>
      <span className="alta-dir">
        <input
          id={id}
          name="slug"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck="false"
          aria-describedby={`${id}-estado`}
          aria-invalid={status?.free === false || undefined}
          value={value}
          onChange={(e) => onType(cleanAddress(e.target.value))}
        />
        <span>.{DOMAIN}</span>
      </span>
      <span className="field-hint" id={`${id}-estado`} aria-live="polite">
        <Status value={value} status={status} onType={onType} />
      </span>
    </div>
  );
}
