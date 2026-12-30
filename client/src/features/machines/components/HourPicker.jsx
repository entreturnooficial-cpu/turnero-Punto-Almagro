import { hoursLabel, shortRange } from '../../../shared/utils/format.js';
import { pickHours } from '../utils/hours.js';

const STATE = { free: 'Libre', busy: 'Ocupada', mine: 'Ya es tuya', past: 'Ya pasó' };

/** Las horas del turno para elegir cuándo se usa la máquina. min: lo mínimo que se alquila, en minutos. */
export function HourPicker({ hours, picked, min, onPick }) {
  const isPicked = (h) => Boolean(picked) && h.start >= picked.start && h.end <= picked.end;
  const help = hours.some((h) => h.state === 'free')
    ? `Tocá la primera y la última hora que la necesitás.${
        min > 60 ? ` Se alquila por ${hoursLabel(min)} como mínimo.` : ''
      }`
    : 'Ya no quedan horas libres de esta máquina en ese turno.';
  return (
    <fieldset className="hour-pick">
      <legend>¿A qué hora?</legend>
      <p className="small muted">{help}</p>
      <div className="hour-grid">
        {hours.map((h) => (
          <button
            key={h.start}
            type="button"
            className={`hour is-${h.state}${isPicked(h) ? ' on' : ''}`}
            aria-pressed={isPicked(h)}
            disabled={h.state !== 'free'}
            onClick={() => onPick(pickHours(hours, picked, h, min))}
          >
            <strong>{shortRange(h.start, h.end)}</strong>
            <small>{isPicked(h) ? 'Elegida' : STATE[h.state]}</small>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
