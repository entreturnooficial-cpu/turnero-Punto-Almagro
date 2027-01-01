import { Icon } from '../../../shared/ui/Icon.jsx';
import {
  DAYS_SHORT,
  addDays,
  fmtDate,
  fmtWeek,
  range,
  startOfWeek,
  today,
  weekday,
} from '../../../shared/utils/format.js';

/** Qué es cada día del selector (lo lee el lector de pantalla y aparece al pasar el mouse). */
const HINT = {
  base: 'el día que elegiste',
  serie: 'ya está en las semanas que elegiste',
  on: 'sumado, tocalo para sacarlo',
  gone: 'se ocupó, tocalo para sacarlo',
  libre: 'libre, tocalo para sumarlo',
  tope: 'libre, pero ya tenés el máximo de turnos por reserva',
  ocupado: 'ocupado',
  tuyo: 'ya lo tenés reservado',
  no: 'no se puede reservar',
  cargando: 'buscando si está libre',
};

/**
 * "Agregar días": la semana (de lunes a domingo) con el mismo box y horario. Los días libres se
 * tocan para sumarlos a la reserva o sacarlos; todo se paga junto. Se mueve de a una semana, desde
 * esta hasta la última que se puede reservar (lastWeek).
 * states: { [fecha]: estado } (ver slotState). base: el día que se eligió en la agenda. included:
 * las fechas que ya entran por "fijo todas las semanas" (las otras semanas de los días elegidos).
 * extra: los días sumados. weeks: cuántas semanas se repite cada día. count / max: cuántos turnos
 * van y cuántos se pueden reservar juntos.
 */
export function DaysPicker({
  boxName,
  start,
  end,
  weekStart,
  lastWeek,
  onWeek,
  base,
  included,
  extra,
  weeks,
  states,
  count,
  max,
  onToggle,
}) {
  const t = today();
  const full = count >= max;
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const kindOf = (d) => {
    const st = d < t ? 'no' : states[d];
    if (d === base) return st && st !== 'libre' ? 'ocupado' : 'base'; // se lo pueden ganar mientras elige
    if (included.includes(d) && st === 'libre') return 'serie';
    if (extra.includes(d)) return st === 'libre' ? 'on' : 'gone';
    if (st === 'libre') return full ? 'tope' : 'libre';
    return st ?? 'cargando';
  };

  return (
    <section className="more-days" aria-labelledby="bk-more-days">
      <div className="more-days-head">
        <span className="repeat-label" id="bk-more-days">
          Sumá otros días
        </span>
        <span className="small muted">
          {boxName} · {range(start, end)}
        </span>
      </div>
      <div className="week-nav">
        <button
          type="button"
          className="icon-btn round"
          aria-label="Semana anterior"
          disabled={weekStart <= startOfWeek(t)}
          onClick={() => onWeek(addDays(weekStart, -7))}
        >
          <Icon name="left" size={18} />
        </button>
        <strong aria-live="polite">{fmtWeek(weekStart)}</strong>
        <button
          type="button"
          className="icon-btn round"
          aria-label="Semana siguiente"
          disabled={weekStart >= lastWeek}
          onClick={() => onWeek(addDays(weekStart, 7))}
        >
          <Icon name="right" size={18} />
        </button>
      </div>
      <div className="pick-days" role="group" aria-label="Días de la semana">
        {days.map((d) => {
          const kind = kindOf(d);
          const hint = HINT[kind];
          return (
            <button
              key={d}
              type="button"
              className={`pick-day ${kind}`}
              aria-pressed={kind === 'base' || kind === 'serie' || kind === 'on'}
              aria-label={`${fmtDate(d)}: ${hint}`}
              title={hint[0].toUpperCase() + hint.slice(1)}
              disabled={!['libre', 'on', 'gone'].includes(kind)}
              onClick={() => onToggle(d)}
            >
              <span className="dow">{DAYS_SHORT[weekday(d)]}</span>
              <span className="dnum">{Number(d.slice(8))}</span>
            </button>
          );
        })}
      </div>
      <p className="small muted">
        {full
          ? `Llegaste a ${max} turnos: es lo máximo que se reserva junto.`
          : weeks > 1
            ? `Tocá los días libres para sumarlos: cada uno se repite las ${weeks} semanas. Los tachados están ocupados.`
            : 'Tocá los días libres para sumarlos. Los tachados están ocupados.'}
      </p>
    </section>
  );
}
