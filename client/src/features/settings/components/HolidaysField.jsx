import { useHolidays } from '../hooks/useSettings.js';
import { dayLabel, isWithin } from '../utils/closures.js';

/** Un feriado cerrado no cancela lo que ya está reservado: se avisa para que ella decida. */
function Booked({ n }) {
  if (!n) return null;
  return (
    <span className="small warn-text">
      {n === 1 ? 'Hay 1 reserva ese día: sigue en pie.' : `Hay ${n} reservas ese día: siguen en pie.`}
    </span>
  );
}

/**
 * Ajustes → feriados. Salen solos y están cerrados; ella marca los que atiende igual. Se guarda con el resto del formulario.
 * closures: los días que cerró ella (ClosuresPanel): un feriado que cae ahí no se atiende aunque lo marque.
 */
export function HolidaysField({ openHolidays, closures = [], onChange }) {
  const q = useHolidays();
  const holidays = q.data?.holidays ?? [];
  const booked = q.data?.booked ?? {};
  const toggle = (d) =>
    onChange({
      openHolidays: openHolidays.includes(d)
        ? openHolidays.filter((x) => x !== d)
        : [...openHolidays, d].sort(),
    });
  const stateOf = (d) => {
    if (!openHolidays.includes(d)) return '(cerrado)';
    return closures.some((x) => isWithin(d, x)) ? '(cerrado: está en tus días cerrados)' : '(abierto)';
  };

  return (
    <fieldset className="field plain-fieldset holidays">
      <legend>Feriados</legend>
      <p className="muted small">
        Los feriados nacionales están cerrados. Marcá los que atendés igual. Los puentes turísticos los define
        el Gobierno cada año: si cerrás, agregalos arriba, en «Días cerrados».
      </p>
      {q.error && <p className="small warn-text">No se pudieron cargar los feriados: {q.error.message}</p>}
      {holidays.length > 0 && (
        <ul>
          {holidays.map((h) => (
            <li key={h.date}>
              <label className="holiday">
                <input
                  type="checkbox"
                  checked={openHolidays.includes(h.date)}
                  onChange={() => toggle(h.date)}
                />
                <span>
                  {dayLabel(h.date)} · {h.name}
                  <span className="muted"> {stateOf(h.date)}</span>
                </span>
              </label>
              {!openHolidays.includes(h.date) && <Booked n={booked[h.date]} />}
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
