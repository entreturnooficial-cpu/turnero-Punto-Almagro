import { DAYS, fmtDate, hoursLabel, money, range, weekday } from '../../../shared/utils/format.js';

/**
 * Resumen del turno: box, día (o "cada martes desde el 25/11" si son varias semanas), horario y total.
 * style lleva el color del box (--box).
 */
export function Ticket({ boxName, style, dates, start, end, total }) {
  const n = dates.length;
  const first = dates[0];
  const when =
    n > 1
      ? `Cada ${DAYS[weekday(first)].toLowerCase()} desde el ${Number(first.slice(8))}/${Number(first.slice(5, 7))}`
      : fmtDate(first);
  return (
    <div className="ticket" style={style}>
      <div>
        <span className="ticket-box">
          <i className="box-dot" />
          {boxName}
          {n > 1 && ` · ${n} semanas`}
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
