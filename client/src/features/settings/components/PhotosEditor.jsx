import { useId, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { MAX_PHOTOS } from '../../../shared/utils/photos.js';
import './photos-editor.css';

/**
 * Las fotos de un box, una máquina o la entrada. Arriba, la elegida en grande; abajo, todas en chico y el botón para sumar
 * (se pueden elegir varias juntas). La elegida se puede poner primera o quitar.
 *  - photos: [{ id, src, alt }]; la primera es la principal.
 *  - onAdd(files): las sube y promete el número de la última (nada, si no se pudo).
 *  - children(photo): lo que se escribe de la elegida.
 */
export function PhotosEditor({ photos, busy, onAdd, onFirst, onRemove, children }) {
  const inputId = useId();
  const [chosen, setChosen] = useState(null);
  const found = photos.findIndex((p) => p.id === chosen);
  const at = Math.max(0, found);
  const photo = photos[at];
  const pick = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const last = files.length > 0 && (await onAdd(files));
    if (last) setChosen(last);
  };

  return (
    <div className="photos-editor">
      {photo && <img className="photos-main" src={photo.src} alt={photo.alt} />}
      <ul className="photos-thumbs">
        {photos.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              aria-label={`Elegir la foto ${i + 1}`}
              aria-current={i === at}
              onClick={() => setChosen(p.id)}
            >
              <img src={p.src} alt="" />
            </button>
          </li>
        ))}
        {photos.length < MAX_PHOTOS && (
          <li>
            <input
              id={inputId}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={pick}
            />
            <label htmlFor={inputId} className={busy ? 'disabled' : ''}>
              {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="plus" size={16} />}
              {photos.length ? 'Sumar' : 'Subir fotos'}
            </label>
          </li>
        )}
      </ul>
      {photo && children?.(photo)}
      {photo && (
        <div className="photos-actions">
          {at > 0 && (
            <button type="button" className="inline-link" disabled={busy} onClick={() => onFirst(photo.id)}>
              Poner primera
            </button>
          )}
          <button type="button" className="inline-link" disabled={busy} onClick={() => onRemove(photo.id)}>
            Quitar esta foto
          </button>
        </div>
      )}
    </div>
  );
}
