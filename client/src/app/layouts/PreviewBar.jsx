import { previewAs } from '../../shared/preview.js';

/** Arriba de todo en «Verla como profesional»: dice qué se está viendo y deja volver al panel. */
export function PreviewBar() {
  const back = () => {
    previewAs(null);
    window.location.assign('/admin/agenda');
  };
  return (
    <aside className="preview-bar" aria-label="Vista previa">
      <p>
        <strong>Así la ve un profesional.</strong> Desde acá no se reserva ni se cambia nada.
      </p>
      <button type="button" className="preview-back" onClick={back}>
        Volver a tu panel
      </button>
    </aside>
  );
}
