import { useState } from 'react';
import { addDays, fmtDateShort, today } from '../../../shared/utils/format.js';
import { useHolidays } from '../hooks/useSettings.js';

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
 * atiende igual y agrega otros días (puentes, vacaciones). Se guarda con el resto del formulario (saved: los cerrados
 * que ya están guardados).
 */
export function HolidaysField({ openHolidays, closedDates, saved, onChange }) {
  const q = useHolidays();
  const [date, setDate] = useState('');
  const [added, setAdded] = useState(null); // el que entró en la lista por lo que hay en el campo: si se corrige, se cambia
  const holidays = q.data?.holidays ?? [];
  const booked = q.data?.booked ?? {};
  const extra = closedDates.filter((d) => d >= today());

  const toggle = (d) =>
    onChange({
      openHolidays: openHolidays.includes(d)
        ? openHolidays.filter((x) => x !== d)
        : [...openHolidays, d].sort(),
    });
  /** Con elegirlo alcanza: quien guardaba sin tocar «Agregar» creía que ese día había quedado cerrado. */
  const choose = (next) => {
    const others = closedDates.filter((d) => d !== added || saved.includes(d));
    const isNew = next >= today() && !others.includes(next);
    setDate(next);
    setAdded(isNew ? next : null);
    if (isNew || added) onChange({ closedDates: isNew ? [...others, next].sort() : others });
  };
  /** Al salir del campo, con Enter o con «Agregar», queda vacío para elegir otro. */
  const done = () => {
    setDate('');
    setAdded(null);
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
            onChange={(e) => choose(e.target.value)}
            onBlur={done}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault(); // que no guarde el formulario
              done();
            }}
          />
        </label>
        <button type="button" className="btn btn-ghost" onClick={done} disabled={!date}>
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
