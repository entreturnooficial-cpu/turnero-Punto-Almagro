import { Icon } from '../../../shared/ui/Icon.jsx';
import { Spinner } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  addDays,
  fmtDate,
  fmtWeek,
  localNow,
  minToStr,
  startOfWeek,
  today,
  weekday,
} from '../../../shared/utils/format.js';
import { boxStyle } from '../../boxes/index.js';
import { useSwipe } from '../../../shared/hooks/useSwipe.js';
import { dayInfo, reasonOf } from '../utils/day-info.js';
import { whenText } from '../utils/one-box.js';
import { CalTop } from './CalTop.jsx';

function DayStrip({ weekStart, day, days, onPick }) {
  const t = today();
  return (
    <div className="day-strip">
      {Array.from({ length: 7 }, (_, i) => {
        const date = addDays(weekStart, i);
        const data = days?.find((d) => d.date === date);
        const { pct, text: info, dim } = dayInfo(data);
        const cls = ['day-btn', date === day && 'active', date === t && 'is-today', dim && 'dim']
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={date}
            type="button"
            className={cls}
            aria-pressed={date === day}
            aria-label={`${fmtDate(date)}${info ? `: ${info.toLowerCase()}` : ''}`}
            onClick={() => onPick(date)}
          >
            <span className="dow">{date === t ? 'Hoy' : DAYS_SHORT[weekday(date)]}</span>
            <span className="dnum">{Number(date.slice(8))}</span>
            <span className="meter" aria-hidden="true">
              <i style={{ width: `${pct}%` }} />
            </span>
            <span className="dinfo">{info}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Agenda de un día con una columna por box y los bloques en proporción a su duración.
 * renderItem(item, box, date, pos) dibuja cada bloque; pos.style lo ubica en la grilla.
 * solo: es la de un box; sus turnos van uno al lado del otro, sin la grilla de horas.
 * next: el próximo turno libre, para ir derecho a él desde un día cerrado.
 * La usan la inquilina y la administradora.
 */
export function DayCalendar({
  agenda,
  settings,
  nav,
  renderItem,
  onBoxInfo,
  solo = false,
  next,
  isFetching = false,
}) {
  const { day, weekStart, dir, goTo, shiftDay, shiftWeek } = nav;
  const boxes = agenda?.boxes ?? [];
  const dayData = agenda?.days.find((d) => d.date === day);
  const t = today();

  const swipe = useSwipe(shiftDay);

  let grid;
  if (!dayData || !settings) {
    grid = (
      <div className="tl-empty">
        <Spinner label="Cargando la agenda…" />
      </div>
    );
  } else {
    const lists = boxes.map((b) => dayData.boxes[b.id] ?? []);
    const all = lists.flat();
    const anim = dir > 0 ? ' from-right' : dir < 0 ? ' from-left' : '';
    if (!boxes.length) {
      grid = (
        <div className="tl-empty">
          <p>
            <strong>Todavía no hay consultorios disponibles para reservar.</strong>
          </p>
        </div>
      );
    } else if (!all.length) {
      grid = (
        <div className={`tl-empty${anim}`} key={day}>
          <p>
            <strong>Este día está cerrado.</strong>
          </p>
          {reasonOf(dayData) && <p className="muted">{reasonOf(dayData)}</p>}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => (next ? goTo(next.date) : shiftDay(1))}
          >
            {next ? `Próximo turno libre: ${whenText(next)}` : 'Ver el día siguiente'}
            <Icon name="right" size={16} />
          </button>
        </div>
      );
    } else if (solo && boxes.length === 1) {
      const [box] = boxes;
      grid = (
        <div className={`solo-cards${anim}`} key={day} role="list" aria-label={box.name}>
          {lists[0].map((it, n) => (
            <div
              role="listitem"
              key={`${it.kind}-${it.start}-${it.end}`}
              style={{ '--i': n, '--len': (it.end - it.start) / 60 }}
            >
              {renderItem(it, box, day, {})}
            </div>
          ))}
        </div>
      );
    } else {
      let from = settings.openMin;
      let to = settings.closeMin;
      for (const it of all) {
        from = Math.min(from, it.start);
        to = Math.max(to, it.end);
      }
      from = Math.floor(from / 60) * 60;
      to = Math.ceil(to / 60) * 60;
      const hours = (to - from) / 60;
      const now = localNow();
      const showNow = day === t && now.min > from && now.min < to;

      grid = (
        <div className={`tl${anim}`} key={day} style={{ '--cols': boxes.length }}>
          <div className="tl-head">
            <span />
            {boxes.map((b) => (
              <button
                key={b.id}
                type="button"
                className="tl-boxhead"
                style={boxStyle(boxes, b.id)}
                onClick={() => onBoxInfo?.(b)}
                aria-label={`Qué tiene ${b.name}`}
              >
                <i className="box-dot" />
                <span>{b.name}</span>
                <Icon name="info" size={15} />
              </button>
            ))}
          </div>
          <div className="tl-body" style={{ height: `calc(var(--hour) * ${hours})` }}>
            <div className="tl-times" aria-hidden="true">
              {Array.from({ length: hours + 1 }, (_, k) => (
                <span key={k} className="tl-hour" style={{ top: `calc(var(--hour) * ${k})` }}>
                  {minToStr(from + k * 60)}
                </span>
              ))}
            </div>
            {boxes.map((b, bi) => (
              <div
                key={b.id}
                className="tl-col"
                style={boxStyle(boxes, b.id)}
                role="list"
                aria-label={b.name}
              >
                {lists[bi].map((it, n) => {
                  const pos = {
                    style: {
                      top: `calc(var(--hour) * ${(it.start - from) / 60} + 2px)`,
                      height: `calc(var(--hour) * ${(it.end - it.start) / 60} - 4px)`,
                      '--i': n + bi,
                    },
                    compact: it.end - it.start < 90,
                  };
                  return (
                    <div role="listitem" key={`${it.kind}-${it.start}-${it.end}`}>
                      {renderItem(it, b, day, pos)}
                    </div>
                  );
                })}
              </div>
            ))}
            {showNow && (
              <div className="tl-now" style={{ top: `calc(var(--hour) * ${(now.min - from) / 60})` }}>
                <span>{minToStr(now.min)}</span>
              </div>
            )}
          </div>
        </div>
      );
    }
  }

  const away = weekStart !== startOfWeek(t) || day !== t;
  return (
    <div className="cal" aria-busy={isFetching} {...swipe}>
      <CalTop label={fmtWeek(weekStart)} unit="Semana" away={away} onShift={shiftWeek} />
      <DayStrip weekStart={weekStart} day={day} days={agenda?.days} onPick={goTo} />
      <div className="day-bar">
        <button
          type="button"
          className="icon-btn round"
          onClick={() => shiftDay(-1)}
          aria-label="Día anterior"
        >
          <Icon name="left" size={18} />
        </button>
        <h2 className="day-title" aria-live="polite">
          {fmtDate(day)}
        </h2>
        <button
          type="button"
          className="icon-btn round"
          onClick={() => shiftDay(1)}
          aria-label="Día siguiente"
        >
          <Icon name="right" size={18} />
        </button>
      </div>
      {/* Un día cerrado con turnos (reservados antes o publicados aparte): se avisa arriba de la grilla. */}
      {reasonOf(dayData) && Object.values(dayData.boxes).some((items) => items.length > 0) && (
        <p className="muted small holiday-note">
          {reasonOf(dayData).replace(/([^.!?…])$/, '$1.')} Solo se atienden los horarios que figuran acá.
        </p>
      )}
      {grid}
      <p className="swipe-hint">Deslizá para cambiar de día</p>
    </div>
  );
}

/** Referencias de colores de la agenda: [['free', 'Libre'], ...]. */
export function Legend({ items }) {
  return (
    <div className="legend">
      {items.map(([kind, label]) => (
        <span key={kind}>
          <i className={`sw ${kind}`} />
          {label}
        </span>
      ))}
    </div>
  );
}
