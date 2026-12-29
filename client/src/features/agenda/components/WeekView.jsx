import { Fragment } from 'react';
import { Spinner } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  addDays,
  fmtDate,
  fmtWeek,
  startOfWeek,
  today,
  weekday,
} from '../../../shared/utils/format.js';
import { useSwipe } from '../hooks/useSwipe.js';
import { boxVar, isHoliday } from '../utils/days.js';
import { CalTop } from './CalTop.jsx';

/**
 * La semana entera en una grilla. En la compu, una fila por box y una columna por día; en el celular, al
 * revés, así entra sin correrla de costado (--d y --b dicen el día y el box de cada celda).
 * renderChip(item, box, date) dibuja cada turno.
 */
export function WeekView({ agenda, nav, onOpenDay, renderChip, isFetching = false }) {
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(nav.weekStart, i));
  const boxes = agenda?.boxes ?? [];
  const byDate = Object.fromEntries((agenda?.days ?? []).map((d) => [d.date, d]));
  const loaded = days.every((d) => byDate[d]);
  const swipe = useSwipe(nav.shiftWeek);

  return (
    <div className="cal" {...swipe} aria-busy={isFetching}>
      <CalTop
        label={fmtWeek(nav.weekStart)}
        unit="Semana"
        onShift={nav.shiftWeek}
        away={nav.weekStart !== startOfWeek(t)}
      />
      {!loaded ? (
        <div className="tl-empty">
          <Spinner label="Cargando la semana…" />
        </div>
      ) : (
        <div className="wk-scroll">
          <div className="wk" style={{ '--n': boxes.length }}>
            {days.map((d, di) => (
              <button
                key={d}
                type="button"
                className={`wk-day${d === t ? ' is-today' : ''}${d < t ? ' past' : ''}`}
                style={{ '--d': di }}
                onClick={() => onOpenDay(d)}
                aria-label={`Ver ${fmtDate(d)}`}
              >
                <span>{d === t ? 'Hoy' : DAYS_SHORT[weekday(d)]}</span>
                <strong>{Number(d.slice(8))}</strong>
              </button>
            ))}
            {boxes.map((b, bi) => [
              <div key={b.id} className="wk-box" style={{ ...boxVar(bi), '--b': bi }}>
                <i className="box-dot" />
                <span>{b.name}</span>
              </div>,
              ...days.map((d, di) => {
                const items = byDate[d].boxes[b.id] ?? [];
                return (
                  <div
                    key={`${b.id}-${d}`}
                    className={`wk-cell${d < t ? ' past' : ''}`}
                    style={{ '--b': bi, '--d': di }}
                  >
                    {items.length ? (
                      items.map((it) => (
                        <Fragment key={`${it.kind}-${it.start}`}>{renderChip(it, b, d)}</Fragment>
                      ))
                    ) : (
                      <span className="wk-closed" title={byDate[d].closedReason ?? undefined}>
                        {isHoliday(byDate[d]) ? 'Feriado' : 'Cerrado'}
                      </span>
                    )}
                  </div>
                );
              }),
            ])}
          </div>
        </div>
      )}
      <p className="swipe-hint">Deslizá para cambiar de semana</p>
    </div>
  );
}
