import {
  DAYS_SHORT,
  addDays,
  daysBetween,
  fmtDate,
  fmtMonth,
  monthRange,
  today,
} from '../../../shared/utils/format.js';
import { useSwipe } from '../hooks/useSwipe.js';
import { boxVar, dayInfo } from '../utils/days.js';
import { CalTop } from './CalTop.jsx';

const MAX_EVENTS = 3; // los que entran en el cuadro de un día

/**
 * El mes entero: cada día dice cuántos turnos libres quedan y qué hay (events, según quién mira). Tocar un
 * día lo abre. En el celular los turnos son puntos con el color de su box.
 */
export function MonthView({ agenda, nav, onOpenDay, eventsOf, isFetching = false }) {
  const t = today();
  const month = nav.day.slice(0, 7);
  const { from, to } = monthRange(nav.day);
  const boxes = agenda?.boxes ?? [];
  const byDate = Object.fromEntries((agenda?.days ?? []).map((d) => [d.date, d]));
  const dates = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
  const swipe = useSwipe(nav.shiftMonth);

  return (
    <div className="cal" {...swipe} aria-busy={isFetching}>
      <CalTop label={fmtMonth(nav.day)} unit="Mes" onShift={nav.shiftMonth} away={month !== t.slice(0, 7)} />
      <div className="mo">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <span key={d} className="mo-dow" aria-hidden="true">
            {DAYS_SHORT[d]}
          </span>
        ))}
        {dates.map((date) => {
          const data = byDate[date];
          const info = dayInfo(data, date);
          const events = eventsOf(data, boxes);
          const cls = [
            'mo-day',
            date.slice(0, 7) !== month && 'out',
            date === t && 'is-today',
            date < t && 'past',
            info.closed && 'closed',
          ]
            .filter(Boolean)
            .join(' ');
          const what = events.map((e) => `${e.text} de ${e.hours}`).join(', ');
          return (
            <button
              key={date}
              type="button"
              className={cls}
              onClick={() => onOpenDay(date)}
              aria-label={`${fmtDate(date)}${info.text ? `: ${info.text.toLowerCase()}` : ''}${what ? `. ${what}` : ''}`}
            >
              <span className="mo-num">{Number(date.slice(8))}</span>
              {events.length > 0 && (
                <span className="mo-events">
                  {events.slice(0, MAX_EVENTS).map((e) => (
                    <span key={e.key} className={`mo-ev ${e.tone}`} style={boxVar(e.box)}>
                      <i />
                      <span>
                        {e.hours.replace(' h', '')} · {e.text}
                      </span>
                    </span>
                  ))}
                  {events.length > MAX_EVENTS && (
                    <span className="mo-more">+{events.length - MAX_EVENTS}</span>
                  )}
                </span>
              )}
              {info.free > 0 ? (
                <span className="mo-free">
                  <b>{info.free}</b>
                  <span> {info.free === 1 ? 'libre' : 'libres'}</span>
                </span>
              ) : (
                info.text && date >= t && <span className="mo-note">{info.text}</span>
              )}
            </button>
          );
        })}
      </div>
      <p className="swipe-hint">Deslizá para cambiar de mes</p>
    </div>
  );
}

/** Qué quiere decir cada cosa en el mes. */
export function MonthLegend({ boxes, own = false }) {
  return (
    <div className="legend">
      <span>
        <b className="mo-sample">3</b>
        Turnos libres ese día
      </span>
      {(boxes ?? []).map((b, i) => (
        <span key={b.id}>
          <i className="box-dot" style={boxVar(i)} />
          {b.name}
        </span>
      ))}
      {own && (
        <span>
          <i className="sw block" />
          Uso propio
        </span>
      )}
      <span>Tocá un día para abrirlo</span>
    </div>
  );
}
