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
import { boxStyle } from '../../boxes/index.js';
import { useSwipe } from '../../../shared/hooks/useSwipe.js';
import { isHoliday } from '../utils/day-info.js';
import { CalTop } from './CalTop.jsx';

/** Hasta cuántos boxes entran a lo ancho de un celular; con más, la grilla se corre de costado. */
const FIT_PHONE = 3;

/**
 * La semana entera en una grilla: una fila por box y una columna por día. En el celular va al revés, un renglón por
 * día y una columna por box: por eso cada celda dice en qué día (--d) y en qué box (--b) está.
 * renderChip(item, box, date) dibuja cada bloque. La usan la profesional y la administradora.
 */
export function WeekView({ agenda, nav, renderChip, isFetching = false }) {
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(nav.weekStart, i));
  const boxes = agenda?.boxes ?? [];
  const byDate = Object.fromEntries((agenda?.days ?? []).map((d) => [d.date, d]));
  const loaded = days.every((d) => byDate[d]);
  const fits = boxes.length <= FIT_PHONE;
  const swipe = useSwipe(nav.shiftWeek);

  return (
    <div className="cal" aria-busy={isFetching} {...(fits && swipe)}>
      <CalTop
        label={fmtWeek(nav.weekStart)}
        unit="Semana"
        away={nav.weekStart !== startOfWeek(t)}
        onShift={nav.shiftWeek}
      />
      {!loaded ? (
        <div className="tl-empty">
          <Spinner label="Cargando la semana…" />
        </div>
      ) : (
        <div className={`wk-scroll${fits ? ' fits' : ''}`}>
          <div className="wk" style={{ '--boxes': boxes.length }}>
            {days.map((d, di) => (
              <button
                key={d}
                type="button"
                className={`wk-day${d === t ? ' is-today' : ''}`}
                style={{ '--d': di }}
                onClick={() => nav.openDay(d)}
                aria-label={`Ver ${fmtDate(d)}`}
              >
                <span>{d === t ? 'Hoy' : DAYS_SHORT[weekday(d)]}</span>
                <strong>{Number(d.slice(8))}</strong>
              </button>
            ))}
            {boxes.map((b, bi) => [
              <div key={b.id} className="wk-box" style={{ ...boxStyle(boxes, b.id), '--b': bi }}>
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
      {fits && <p className="swipe-hint">Deslizá para cambiar de semana</p>}
    </div>
  );
}
