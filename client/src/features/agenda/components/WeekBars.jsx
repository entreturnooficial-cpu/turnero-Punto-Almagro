import { DAYS_SHORT, fmtDate, today, weekday } from '../../../shared/utils/format.js';

/** Lo que dice cada día: cuántos turnos libres quedan, o por qué no hay. */
const saidOf = (d) => `${fmtDate(d.date)}: ${d.text.toLowerCase()}`;

/** «Lun»; donde no entra, la inicial. */
function Weekday({ date }) {
  const name = DAYS_SHORT[weekday(date)];
  return (
    <>
      {name[0]}
      <i>{name.slice(1)}</i>
    </>
  );
}

/**
 * Los turnos libres de los próximos días, uno por columna: un bloque por turno, prendido si está libre. days sale de
 * outlook() (utils/one-box.js); sin datos todavía, deja el lugar.
 */
export function WeekBars({ days = [] }) {
  const t = today();
  return (
    <div
      className="free-days"
      role="img"
      aria-label={`Turnos libres por día. ${days.map(saidOf).join('. ')}.`}
      aria-hidden={!days.length}
    >
      <div className="free-row">
        {days.map((d, i) => {
          const now = d.date === t;
          const shut = d.closed;
          return (
            <div
              key={d.date}
              className={`free-day${now ? ' is-today' : ''}${shut ? ' is-shut' : ''}${d.free ? '' : ' is-none'}`}
              style={{ '--i': i }}
            >
              <span className="free-n">{shut ? d.text : d.free}</span>
              {shut ? (
                <span className={`free-shut${d.text === 'Feriado' ? ' is-holiday' : ''}`}>
                  <span>{d.text}</span>
                </span>
              ) : (
                <span className="free-stack" style={{ '--n': d.total }}>
                  {Array.from({ length: d.total }, (_, k) => (
                    <i key={k} className={k < d.free ? 'on' : ''} />
                  ))}
                </span>
              )}
              <small>
                {now ? 'Hoy' : <Weekday date={d.date} />}
                <span> {Number(d.date.slice(8))}</span>
              </small>
            </div>
          );
        })}
      </div>
    </div>
  );
}
