import { useId } from 'react';

/**
 * Subir, cambiar o quitar una foto, con su miniatura. src vacío: todavía no hay.
 * noun: cómo se la nombra en el botón. whole: la miniatura la muestra entera (un logo), sin recortarla.
 */
export function PhotoPicker({ src, alt, busy, noun = 'foto', whole = false, onPick, onRemove }) {
  const id = useId();
  return (
    <div className="photo-control">
      {src ? (
        <img src={src} alt={alt} className={`photo-thumb${whole ? ' whole' : ''}`} />
      ) : (
        <span className="photo-thumb empty-photo" aria-hidden="true" />
      )}
      <label htmlFor={id} className={`btn btn-ghost btn-sm${busy ? ' disabled' : ''}`}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {src ? `Cambiar ${noun}` : `Subir ${noun}`}
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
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
