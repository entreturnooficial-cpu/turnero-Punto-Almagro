import { VIEWS } from '../hooks/useAgendaView.js';

/** Día, Semana o Mes. */
export function ViewSwitch({ view, onChange }) {
  return (
    <div className="seg" role="group" aria-label="Vista">
      {VIEWS.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={view === key ? 'on' : ''}
          aria-pressed={view === key}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
