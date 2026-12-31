import { useQuery } from '@tanstack/react-query';
import { authApi } from '../../features/auth/index.js';
import { useBoxes } from '../../features/boxes/index.js';
import { currentPreview, previewAs } from '../../shared/preview.js';

const names = new Intl.ListFormat('es', { type: 'conjunction' });

/**
 * Por qué al cambiar de categoría puede no cambiar el precio: un box con su propio precio se cobra igual a todas.
 * Vacío si ninguno tiene.
 */
function samePriceNote(boxes) {
  const own = boxes.filter((b) => Number.isFinite(b.pricePerHour)).map((b) => b.name);
  if (!own.length) return '';
  if (own.length === boxes.length) return 'Los precios no cambian: cada consultorio tiene su propio precio.';
  return `En ${names.format(own)} el precio no cambia: ${own.length > 1 ? 'tienen el suyo' : 'tiene el suyo'}.`;
}

/** Arriba de todo en «Verla como profesional»: dice qué se está viendo y deja volver al panel. */
export function PreviewBar() {
  // Cada categoría ve otros precios: se elige como cuál mirar.
  const info = useQuery({ queryKey: ['signup-info'], queryFn: authApi.signupInfo });
  const categories = info.data?.categories ?? [];
  const choose = categories.length > 1; // con una sola no hay nada para elegir
  const boxes = useBoxes();
  const note = choose ? samePriceNote(boxes.data ?? []) : '';
  const go = (value, path) => {
    previewAs(value);
    window.location.assign(path);
  };
  const current = currentPreview();
  return (
    <aside className="preview-bar" aria-label="Vista previa">
      <p>
        <strong>Así la ve un profesional.</strong> Desde acá no se reserva ni se cambia nada.
        {note && (
          <>
            {' '}
            {note}{' '}
            <button type="button" className="preview-link" onClick={() => go(null, '/admin/ajustes')}>
              Cambiarlo en Ajustes
            </button>
          </>
        )}
      </p>
      <div className="preview-actions">
        {choose && (
          <label>
            <span>Categoría</span>
            <select
              value={categories.some((c) => c.id === current) ? current : categories[0].id}
              onChange={(e) => go(e.target.value, window.location.pathname)}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="preview-back" onClick={() => go(null, '/admin/agenda')}>
          Volver a tu panel
        </button>
      </div>
    </aside>
  );
}
