import { Icon } from '../../../../shared/ui/Icon.jsx';
import { Spinner } from '../../../../shared/ui/feedback.jsx';
import { DAYS_SHORT, addDays, fmtDate, fmtWeek, today, weekday } from '../../../../shared/utils/format.js';
import { WeekChip } from './AdminSlot.jsx';

const boxVar = (i) => ({ '--box': `var(--box${(i % 3) + 1})` });

/** La semana entera en una grilla: una fila por box y una columna por día. */
export function WeekView({ agenda, nav, onAction, onOpenDay }) {
  const t = today();
  const days = Array.from({ length: 7 }, (_, i) => addDays(nav.weekStart, i));
  const boxes = agenda?.boxes ?? [];
  const byDate = Object.fromEntries((agenda?.days ?? []).map((d) => [d.date, d]));
  const loaded = days.every((d) => byDate[d]);

  return (
    <div className="cal">
      <div className="cal-top">
        <button
          type="button"
          className="icon-btn round"
          onClick={() => nav.shiftWeek(-1)}
          aria-label="Semana anterior"
        >
          <Icon name="left" />
        </button>
        <strong className="week-label">{fmtWeek(nav.weekStart)}</strong>
        <button
          type="button"
          className="icon-btn round"
          onClick={() => nav.shiftWeek(1)}
          aria-label="Semana siguiente"
        >
          <Icon name="right" />
        </button>
      </div>
      {!loaded ? (
        <div className="tl-empty">
          <Spinner label="Cargando la semana…" />
        </div>
      ) : (
        <div className="wk-scroll">
          <div className="wk">
            <div className="wk-corner" />
            {days.map((d) => (
              <button
                key={d}
                type="button"
                className={`wk-day${d === t ? ' is-today' : ''}`}
                onClick={() => onOpenDay(d)}
                aria-label={`Ver ${fmtDate(d)}`}
              >
                <span>{d === t ? 'Hoy' : DAYS_SHORT[weekday(d)]}</span>
                <strong>{Number(d.slice(8))}</strong>
              </button>
            ))}
            {boxes.map((b, bi) => [
              <div key={b.id} className="wk-box" style={boxVar(bi)}>
                <i className="box-dot" />
                {b.name}
              </div>,
              ...days.map((d) => {
                const items = byDate[d].boxes[b.id] ?? [];
                return (
                  <div key={`${b.id}-${d}`} className={`wk-cell${d < t ? ' past' : ''}`}>
                    {items.length ? (
                      items.map((it) => (
                        <WeekChip
                          key={`${it.kind}-${it.start}`}
                          item={it}
                          box={b}
                          date={d}
                          onAction={onAction}
                        />
                      ))
                    ) : (
                      <span className="wk-closed" title={byDate[d].closedReason ?? undefined}>
                        {byDate[d].closedReason?.startsWith('Feriado') ? 'Feriado' : 'Cerrado'}
                      </span>
                    )}
                  </div>
                );
              }),
            ])}
          </div>
        </div>
      )}
    </div>
  );
}
