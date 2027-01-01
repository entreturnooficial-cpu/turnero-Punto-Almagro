import { isPast, today } from '../../../shared/utils/format.js';
import { canBook, whenText } from '../utils/one-box.js';

/**
 * Cuando en la semana o el día que se mira no queda nada para reservar: cuál es el próximo turno libre (next), con el
 * botón para ir, o que por ahora no hay ninguno. Un día cerrado ya lo dice solo (DayCalendar).
 */
export function FullNote({ agenda, boxId, nav, next }) {
  const { view, day, weekStart, goTo } = nav;
  if (view === 'mes' || next === undefined || agenda?.from !== weekStart) return null;
  const days = view === 'dia' ? agenda.days.filter((d) => d.date === day) : agenda.days;
  const items = days.flatMap((d) => d.boxes[boxId].map((it) => ({ ...it, date: d.date })));
  const over = !days.length || days.at(-1).date < today();
  // Lo que todavía no se puede reservar (locked) no está lleno: abajo dice hasta cuándo se puede.
  if (over || items.some((it) => canBook(it) || it.locked) || (view === 'dia' && !items.length)) return null;
  const waitable = items.some((it) => it.kind === 'ocupado' && !isPast(it.date, it.start));
  return (
    <div className="full-note" role="status">
      <p>
        No quedan turnos libres {next ? (view === 'dia' ? 'este día' : 'esta semana') : 'por ahora'}.
        {next && (
          <>
            {' '}
            El próximo: <strong>{whenText(next)}</strong>.
          </>
        )}
        {waitable && ' Si tocás uno ocupado, te avisamos si se libera.'}
      </p>
      {next && (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => goTo(next.date)}>
          Ir a ese día
        </button>
      )}
    </div>
  );
}
