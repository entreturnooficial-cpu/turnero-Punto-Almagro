import {
  DAYS,
  DAYS_SHORT,
  addDays,
  fmtDate,
  fmtDateShort,
  hoursLabel,
  money,
  range,
  weekday,
} from '../../../shared/utils/format.js';

/** "Mié 25/11, jue 26/11 y mar 1/12" */
function listDates(dates) {
  const s = dates.map((d, i) => (i ? fmtDateShort(d).toLowerCase() : fmtDateShort(d)));
  return `${s.slice(0, -1).join(', ')} y ${s.at(-1)}`;
}

/** "mié, jue y sáb": los días de la semana de esas fechas, de lunes a domingo. */
function listWeekdays(dates) {
  const ws = [...new Set(dates.map(weekday))]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((w) => DAYS_SHORT[w].toLowerCase());
  return `${ws.slice(0, -1).join(', ')} y ${ws.at(-1)}`;
}

/** "25/11" */
const dayMonth = (d) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

/**
 * Resumen del turno: box, día (o "cada martes desde el 25/11" si son varias semanas seguidas, "cada mié y
 * jue desde el 25/11" si se repiten varios días, o la lista de días si se sumaron sueltos o se saltea alguna
 * semana), horario y total. weeks: cuántas semanas se repite. style lleva el color del box (--box).
 */
export function Ticket({ boxName, style, dates, weeks = 1, start, end, total }) {
  const n = dates.length;
  const first = dates[0];
  // Todas las semanas el mismo día, sin saltear ninguna: es la reserva fija semanal.
  const weekly = n > 1 && dates.every((d, i) => d === addDays(first, i * 7));
  // Varios días de la semana que se repiten las semanas elegidas.
  const repeated = weeks > 1 && dates.some((d) => weekday(d) !== weekday(first));
  const when =
    n === 1
      ? fmtDate(first)
      : weekly
        ? `Cada ${DAYS[weekday(first)].toLowerCase()} desde el ${dayMonth(first)}`
        : repeated
          ? `Cada ${listWeekdays(dates)} desde el ${dayMonth(first)}`
          : listDates(dates);
  const count = weekly ? `${n} semanas` : repeated ? `${weeks} semanas` : `${n} días`;
  return (
    <div className="ticket" style={style}>
      <div>
        <span className="ticket-box">
          <i className="box-dot" />
          {boxName}
          {n > 1 && ` · ${count}`}
        </span>
        <strong>{when}</strong>
        <span className="muted">
          {range(start, end)} · {hoursLabel(end - start)}
        </span>
      </div>
      <div className="ticket-total">
        <small>{n > 1 ? `${n} turnos` : 'Total'}</small>
        <strong>{money(total)}</strong>
      </div>
    </div>
  );
}
