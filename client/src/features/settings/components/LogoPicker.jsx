import { useId } from 'react';

/** Subir, cambiar o quitar el logo, con su miniatura entera. src vacío: todavía no hay. */
export function LogoPicker({ src, busy, onPick, onRemove }) {
  const id = useId();
  return (
    <div className="logo-picker">
      {src && <img src={src} alt="Logo" />}
      <label htmlFor={id} className={`btn btn-ghost btn-sm${busy ? ' disabled' : ''}`}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {src ? 'Cambiar logo' : 'Subir logo'}
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
      {src && (
        <button type="button" className="inline-link" disabled={busy} onClick={onRemove}>
          Quitar
        </button>
      )}
    </div>
  );
}
