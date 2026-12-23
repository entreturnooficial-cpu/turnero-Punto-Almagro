import { useRef } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { Spinner } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  addDays,
  fmtDate,
  fmtWeek,
  isPast,
  localNow,
  minToStr,
  startOfWeek,
  today,
  weekday,
} from '../../../shared/utils/format.js';

const isHoliday = (day) => Boolean(day?.closedReason?.startsWith('Feriado'));
const boxVar = (i) => ({ '--box': `var(--box${(i % 3) + 1})` });

/** Cuántos turnos libres tiene un día (para la tira de días). */
function dayStats(dayData) {
  let free = 0;
  let total = 0;
  let ahead = 0; // bloques que todavía no terminaron
  for (const items of Object.values(dayData?.boxes ?? {})) {
    for (const it of items) {
      if (it.kind === 'libre' && !it.past) free++;
      if (it.kind !== 'hueco') total++;
      if (!isPast(dayData.date, it.end)) ahead++;
    }
  }
  return { free, total, ahead };
}

function DayStrip({ weekStart, day, days, onPick }) {
  const t = today();
  return (
    <div className="day-strip">
      {Array.from({ length: 7 }, (_, i) => {
        const date = addDays(weekStart, i);
        const data = days?.find((d) => d.date === date);
        const { free, total, ahead } = dayStats(data);
        const past = date < t;
        const closed = data && total === 0;
        const pct = total && !past ? Math.round((free / total) * 100) : 0;
        const info = !data
          ? ''
          : closed
            ? isHoliday(data)
              ? 'Feriado'
              : 'Cerrado'
            : past || (date === t && ahead === 0)
              ? date === t
                ? 'Terminado'
                : 'Pasado'
              : free === 0
                ? 'Completo'
                : `${free} ${free === 1 ? 'libre' : 'libres'}`;
        const cls = [
          'day-btn',
          date === day && 'active',
          date === t && 'is-today',
          (closed || past || (data && free === 0)) && 'dim',
        ]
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
 * La usa la inquilina y, en la etapa siguiente, la administradora.
 */
export function DayCalendar({ agenda, settings, nav, renderItem, onBoxInfo, isFetching = false }) {
  const { day, weekStart, dir, goTo, shiftDay, shiftWeek } = nav;
  const touch = useRef(null);
  const boxes = agenda?.boxes ?? [];
  const dayData = agenda?.days.find((d) => d.date === day);
  const t = today();

  const onTouchStart = (e) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e) => {
    if (!touch.current) return;
    const dx = e.changedTouches[0].clientX - touch.current.x;
    const dy = e.changedTouches[0].clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftDay(dx < 0 ? 1 : -1);
  };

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
            <strong>Todavía no hay boxes disponibles para reservar.</strong>
          </p>
        </div>
      );
    } else if (!all.length) {
      grid = (
        <div className={`tl-empty${anim}`} key={day}>
          <p>
            <strong>Este día el consultorio está cerrado.</strong>
          </p>
          {isHoliday(dayData) && <p className="muted">{dayData.closedReason}</p>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => shiftDay(1)}>
            Ver el día siguiente <Icon name="right" size={16} />
          </button>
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
            {boxes.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className="tl-boxhead"
                style={boxVar(i)}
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
              <div key={b.id} className="tl-col" style={boxVar(bi)} role="list" aria-label={b.name}>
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
    <div className="cal" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} aria-busy={isFetching}>
      <div className="cal-top">
        <button
          type="button"
          className="icon-btn round"
          onClick={() => shiftWeek(-1)}
          aria-label="Semana anterior"
        >
          <Icon name="left" />
        </button>
        <strong className="week-label">{fmtWeek(weekStart)}</strong>
        <button
          type="button"
          className="icon-btn round"
          onClick={() => shiftWeek(1)}
          aria-label="Semana siguiente"
        >
          <Icon name="right" />
        </button>
        {away && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => shiftWeek(0)}>
            Hoy
          </button>
        )}
      </div>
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
      {/* Un feriado con turnos (reservados antes o publicados aparte): se avisa arriba de la grilla. */}
      {isHoliday(dayData) && Object.values(dayData.boxes).some((items) => items.length > 0) && (
        <p className="muted small holiday-note">
          {dayData.closedReason}. Solo se atienden los horarios que figuran acá.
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
