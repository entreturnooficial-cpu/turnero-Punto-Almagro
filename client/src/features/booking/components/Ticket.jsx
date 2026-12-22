import {
  DAYS,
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

/**
 * Resumen del turno: box, día (o "cada martes desde el 25/11" si son varias semanas, o la lista de
 * días si se sumaron otros), horario y total. style lleva el color del box (--box).
 */
export function Ticket({ boxName, style, dates, start, end, total }) {
  const n = dates.length;
  const first = dates[0];
  // Todas las fechas en el mismo día de la semana: es la reserva fija semanal.
  const weekly = n > 1 && dates.every((d) => weekday(d) === weekday(first));
  const when =
    n === 1
      ? fmtDate(first)
      : weekly
        ? `Cada ${DAYS[weekday(first)].toLowerCase()} desde el ${Number(first.slice(8))}/${Number(first.slice(5, 7))}`
        : listDates(dates);
  return (
    <div className="ticket" style={style}>
      <div>
        <span className="ticket-box">
          <i className="box-dot" />
          {boxName}
          {n > 1 && ` · ${n} ${weekly ? 'semanas' : 'días'}`}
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
