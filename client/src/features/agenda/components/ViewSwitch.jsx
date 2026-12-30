import { VIEWS } from '../hooks/useAgendaNav.js';

/** Cómo mirar la agenda: por día, semana o mes. */
export function ViewSwitch({ nav }) {
  return (
    <div className="seg" role="group" aria-label="Vista">
      {VIEWS.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={nav.view === key ? 'on' : ''}
          aria-pressed={nav.view === key}
          onClick={() => nav.setView(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
