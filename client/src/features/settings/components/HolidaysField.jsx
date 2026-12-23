import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, fmtDateShort, today } from '../../../shared/utils/format.js';
import { adminSettingsApi } from '../api/settings.api.js';

/** «Mar 8/12», y con el año si no es el actual. */
const dayLabel = (date) =>
  `${fmtDateShort(date)}${date.slice(0, 4) === today().slice(0, 4) ? '' : `/${date.slice(0, 4)}`}`;

/** Cerrar un día no cancela lo que ya está reservado: se avisa para que ella decida. */
function Booked({ n }) {
  if (!n) return null;
  return (
    <span className="small warn-text">
      {n === 1 ? 'Hay 1 reserva ese día: sigue en pie.' : `Hay ${n} reservas ese día: siguen en pie.`}
    </span>
  );
}

/**
 * Ajustes → feriados y días cerrados. Los feriados nacionales salen solos y están cerrados; ella marca los que
 * atiende igual y agrega otros días (puentes, vacaciones). Se guarda con el resto del formulario.
 */
export function HolidaysField({ openHolidays, closedDates, onChange }) {
  const q = useQuery({ queryKey: ['settings', 'holidays'], queryFn: adminSettingsApi.holidays });
  const [date, setDate] = useState('');
  const holidays = q.data?.holidays ?? [];
  const booked = q.data?.booked ?? {};
  const extra = closedDates.filter((d) => d >= today());

  const toggle = (d) =>
    onChange({
      openHolidays: openHolidays.includes(d)
        ? openHolidays.filter((x) => x !== d)
        : [...openHolidays, d].sort(),
    });
  const add = () => {
    if (date && date >= today() && !closedDates.includes(date))
      onChange({ closedDates: [...closedDates, date].sort() });
    setDate('');
  };

  return (
    <fieldset className="field plain-fieldset holidays">
      <legend>Feriados y días cerrados</legend>
      <p className="muted small">
        Los feriados nacionales están cerrados. Marcá los que atendés igual. Los puentes turísticos los define
        el Gobierno cada año: agregalos abajo si cerrás.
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
                  <span className="muted"> {openHolidays.includes(h.date) ? '(abierto)' : '(cerrado)'}</span>
                </span>
              </label>
              {!openHolidays.includes(h.date) && <Booked n={booked[h.date]} />}
            </li>
          ))}
        </ul>
      )}
      <div className="holiday-add">
        <label className="field">
          <span>Cerrar otro día</span>
          <input
            type="date"
            value={date}
            min={today()}
            max={addDays(today(), 730)}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <button type="button" className="btn btn-ghost" onClick={add} disabled={!date}>
          Agregar
        </button>
      </div>
      {extra.length > 0 && (
        <ul>
          {extra.map((d) => (
            <li key={d}>
              <span>
                {dayLabel(d)} <span className="muted">(cerrado)</span>
              </span>
              <Booked n={booked[d]} />
              <button
                type="button"
                className="link-btn"
                aria-label={`Volver a abrir el ${dayLabel(d)}`}
                onClick={() => onChange({ closedDates: closedDates.filter((x) => x !== d) })}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
