import { Icon } from '../../../shared/ui/Icon.jsx';

/**
 * Encabezado del calendario: qué se está mirando, las flechas para ir y volver, y "Hoy" si se está en otro
 * lado. unit: "Semana" o "Mes". onShift recibe -1, 1 o 0 (hoy).
 */
export function CalTop({ label, unit, onShift, away }) {
  return (
    <div className="cal-top">
      <button
        type="button"
        className="icon-btn round"
        onClick={() => onShift(-1)}
        aria-label={`${unit} anterior`}
      >
        <Icon name="left" />
      </button>
      <strong className="week-label" aria-live="polite">
        {label}
      </strong>
      <button
        type="button"
        className="icon-btn round"
        onClick={() => onShift(1)}
        aria-label={`${unit} siguiente`}
      >
        <Icon name="right" />
      </button>
      {away && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onShift(0)}>
          Hoy
        </button>
      )}
    </div>
  );
}
