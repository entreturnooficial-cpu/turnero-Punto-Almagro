import { Fragment } from 'react';
import { Spinner } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  addDays,
  fmtDate,
  fmtWeek,
  minToStr,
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
 * Cuánto lugar necesita un turno en la compu según lo que dura: hora y precio en dos renglones; uno corto, con menos
 * margen; uno muy corto, todo en un renglón; media hora, en uno más bajo. min: el alto en píxeles.
 */
const FITS = [
  { upTo: 0.9, cls: ' is-tiny is-half', min: 25 },
  { upTo: 1.5, cls: ' is-tiny', min: 34 },
  { upTo: 2.4, cls: ' is-short', min: 54 },
  { upTo: Infinity, cls: '', min: 62 },
];
const fitOf = (hours) => FITS.find((f) => hours < f.upTo);
const HOUR = 25; // lo que mide una hora si todos los turnos son largos

/**
 * La semana de un solo box: una columna por día y cada turno a su hora. En el celular, un renglón por día con los
 * turnos uno al lado del otro. Cada uno dice desde cuándo (--from) y cuánto dura (--len), en horas; una hora mide lo que
 * haga falta para leer el más corto (--hour). ahead: en el celular, los días que ya pasaron no ocupan lugar.
 */
function SoloWeek({ days, byDate, box, nav, ahead, renderChip }) {
  const t = today();
  const skipPast = ahead && days.at(-1) >= t;
  const all = days.flatMap((d) => byDate[d].boxes[box.id] ?? []);
  // De qué hora a qué hora se dibuja: lo que se atiende esa semana. Si está toda cerrada, de 8 a 20.
  const from = all.length ? Math.floor(Math.min(...all.map((it) => it.start)) / 60) * 60 : 480;
  const to = all.length
    ? Math.max(from + 360, Math.ceil(Math.max(...all.map((it) => it.end)) / 60) * 60)
    : 1200;
  const starts = [...new Set(all.map((it) => it.start))];
  const lenOf = (it) => (it.end - it.start) / 60;
  const hour = Math.max(HOUR, ...all.map((it) => fitOf(lenOf(it)).min / lenOf(it)));
  // En el celular, con más de tres por día no entran en un renglón: los días se separan más para no confundirlos.
  const dense = days.some((d) => (byDate[d].boxes[box.id] ?? []).length > 3);
  return (
    <div
      className={`solo-week${skipPast ? ' ahead' : ''}${dense ? ' is-dense' : ''}`}
      style={{ '--hours': (to - from) / 60, '--hour': `${Math.ceil(hour)}px` }}
    >
      <div className="solo-times" aria-hidden="true">
        {starts.map((min) => (
          <span key={min} style={{ '--from': (min - from) / 60 }}>
            {minToStr(min)}
          </span>
        ))}
      </div>
      {days.map((d, i) => {
        const items = byDate[d].boxes[box.id] ?? [];
        return (
          <div
            key={d}
            className={`solo-day${d === t ? ' is-today' : ''}${d < t ? ' past' : ''}`}
            style={{ '--i': i }}
          >
            <button
              type="button"
              className="solo-date"
              onClick={() => nav.openDay(d)}
              aria-label={`Ver ${fmtDate(d)}`}
            >
              <strong>{Number(d.slice(8))}</strong>
              <span>{d === t ? 'Hoy' : DAYS_SHORT[weekday(d)]}</span>
            </button>
            <div className="solo-turns">
              {items.length ? (
                items.map((it) => (
                  <div
                    key={`${it.kind}-${it.start}`}
                    className={`solo-turn${fitOf(lenOf(it)).cls}`}
                    style={{ '--from': (it.start - from) / 60, '--len': lenOf(it) }}
                  >
                    {renderChip(it, box, d)}
                  </div>
                ))
              ) : (
                <span
                  className={`solo-shut${isHoliday(byDate[d]) ? ' is-holiday' : ''}`}
                  title={byDate[d].closedReason ?? undefined}
                >
                  <span>{isHoliday(byDate[d]) ? 'Feriado' : 'Cerrado'}</span>
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * La semana entera en una grilla: una fila por box y una columna por día. En el celular va al revés, un renglón por
 * día y una columna por box: por eso cada celda dice en qué día (--d) y en qué box (--b) está.
 * renderChip(item, box, date) dibuja cada bloque. solo: es la de un box (SoloWeek). La usan la profesional y la
 * administradora.
 */
export function WeekView({ agenda, nav, renderChip, solo = false, ahead = false, isFetching = false }) {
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
      ) : solo && boxes.length === 1 ? (
        <SoloWeek
          key={nav.weekStart}
          days={days}
          byDate={byDate}
          box={boxes[0]}
          nav={nav}
          ahead={ahead}
          renderChip={renderChip}
        />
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
