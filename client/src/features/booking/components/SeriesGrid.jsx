import { DAYS_SHORT, fmtDate, startOfWeek, weekday } from '../../../shared/utils/format.js';

/** Lugar del día en la semana, con el lunes primero (0 = lunes … 6 = domingo). */
const col = (d) => (weekday(d) + 6) % 7;

/**
 * La reserva fija de varios días: una fila por semana y una columna por cada día elegido. Las
 * fechas que se reservan van marcadas y las ocupadas o cerradas (un feriado), tachadas: esas se saltean.
 * dates: todas las fechas de la serie. isOk(fecha): si esa fecha se reserva. lastDay: hasta cuándo se puede reservar hoy.
 */
export function SeriesGrid({ dates, isOk, lastDay }) {
  const cols = [...new Set(dates.map(col))].sort((a, b) => a - b);
  const weeks = [...new Set(dates.map(startOfWeek))].sort();
  return (
    <table className="series-grid">
      <caption className="sr-only">Turnos por semana</caption>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c} scope="col">
              {DAYS_SHORT[(c + 1) % 7]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((w) => (
          <tr key={w}>
            {cols.map((c) => {
              const d = dates.find((x) => startOfWeek(x) === w && col(x) === c);
              if (!d) return <td key={c} />;
              const ok = isOk(d);
              const what = ok
                ? 'se reserva'
                : d > lastDay
                  ? 'todavía no se puede reservar, se saltea'
                  : 'ocupado o cerrado, se saltea';
              return (
                <td key={c} className={ok ? 'ok' : 'no'} title={`${fmtDate(d)}: ${what}`}>
                  <span aria-hidden="true">{Number(d.slice(8))}</span>
                  <span className="sr-only">{`${fmtDate(d)}: ${what}`}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
