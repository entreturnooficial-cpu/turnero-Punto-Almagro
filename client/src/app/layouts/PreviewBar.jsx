import { useQuery } from '@tanstack/react-query';
import { authApi } from '../../features/auth/index.js';
import { currentPreview, previewAs } from '../../shared/preview.js';

/** Arriba de todo en «Verla como profesional»: dice qué se está viendo y deja volver al panel. */
export function PreviewBar() {
  // Si se cobra según el tipo de profesional, cada uno ve otros precios: se elige como cuál mirar.
  const info = useQuery({ queryKey: ['signup-info'], queryFn: authApi.signupInfo });
  const categories = info.data?.categories ?? [];
  const go = (value, path) => {
    previewAs(value);
    window.location.assign(path);
  };
  const current = currentPreview();
  return (
    <aside className="preview-bar" aria-label="Vista previa">
      <p>
        <strong>Así la ve un profesional.</strong> Desde acá no se reserva ni se cambia nada.
      </p>
      {categories.length > 0 && (
        <label>
          Categoría{' '}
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
      <button type="button" onClick={() => go(null, '/admin/agenda')}>
        Volver a tu panel
      </button>
    </aside>
  );
}
