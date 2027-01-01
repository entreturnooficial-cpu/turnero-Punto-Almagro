import { Spinner } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  addDays,
  daysBetween,
  fmtDate,
  fmtMonth,
  monthRange,
  shortRange,
  today,
} from '../../../shared/utils/format.js';
import { boxStyle } from '../../boxes/index.js';
import { useSwipe } from '../../../shared/hooks/useSwipe.js';
import { dayInfo } from '../utils/day-info.js';
import { CalTop } from './CalTop.jsx';

const MAX_EVENTS = 3; // los que entran en el cuadro de un día

/** Los bloques de un día que se anotan en el mes, por hora. */
const eventsOf = (data, boxes, eventOf) =>
  boxes
    .flatMap((box) =>
      (data?.boxes[box.id] ?? []).flatMap((item) => {
        const event = eventOf(item);
        return event ? [{ ...event, box, start: item.start, end: item.end }] : [];
      }),
    )
    .sort((a, b) => a.start - b.start);

function MonthDay({ date, month, data, boxes, eventOf, onOpen }) {
  const t = today();
  const { free, text, closed } = dayInfo(data);
  const events = eventsOf(data, boxes, eventOf);
  const cls = [
    'mo-day',
    date.slice(0, 7) !== month && 'out',
    date === t && 'is-today',
    date < t && 'past',
    closed && 'closed',
  ]
    .filter(Boolean)
    .join(' ');
  const label = [
    text ? `${fmtDate(date)}: ${text.toLowerCase()}` : fmtDate(date),
    events.map((e) => `${e.text} de ${shortRange(e.start, e.end)}`).join(', '),
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <button type="button" className={cls} onClick={() => onOpen(date)} aria-label={label}>
      <span className="mo-num">{Number(date.slice(8))}</span>
      {events.length > 0 && (
        <span className="mo-events">
          {events.slice(0, MAX_EVENTS).map((e) => (
            <span
              key={`${e.box.id}-${e.start}`}
              className={`mo-event ${e.tone}`}
              style={boxStyle(boxes, e.box.id)}
            >
              <i />
              <span>
                {shortRange(e.start, e.end)} {!e.brief && e.text}
              </span>
            </span>
          ))}
          {events.length > MAX_EVENTS && <span className="mo-more">+{events.length - MAX_EVENTS}</span>}
        </span>
      )}
      {free > 0 ? (
        <span className="mo-free">
          <b>{free}</b>
          <span> {free === 1 ? 'libre' : 'libres'}</span>
        </span>
      ) : (
        date >= t && (
          <>
            <span className="mo-note">{text}</span>
            {/* En el celular no entra «Completo»: sin nada, parecía que faltaba cargar. */}
            {text === 'Completo' && (
              <span className="mo-free is-none" aria-hidden="true">
                <b>0</b>
              </span>
            )}
          </>
        )
      )}
    </button>
  );
}

/**
 * El mes entero: cada día dice cuántos turnos libres quedan y qué hay anotado; al tocarlo se abre. En el celular lo
 * anotado son puntos con el color de su box. eventOf(item) elige qué se anota (ver utils/month-events.js).
 */
export function MonthView({ agenda, nav, eventOf, isFetching = false }) {
  const month = nav.day.slice(0, 7);
  const { from, to } = monthRange(nav.day);
  const byDate = Object.fromEntries((agenda?.days ?? []).map((d) => [d.date, d]));
  const loaded = Boolean(byDate[from] && byDate[to]);
  const swipe = useSwipe(nav.shiftMonth);

  return (
    <div className="cal" aria-busy={isFetching} {...swipe}>
      <CalTop
        label={fmtMonth(nav.day)}
        unit="Mes"
        away={month !== today().slice(0, 7)}
        onShift={nav.shiftMonth}
      />
      {loaded ? null : (
        <div className="tl-empty">
          <Spinner label="Cargando el mes…" />
        </div>
      )}
      <div className="mo" hidden={!loaded}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <span key={d} className="mo-dow" aria-hidden="true">
            {DAYS_SHORT[d]}
          </span>
        ))}
        {Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i)).map((date) => (
          <MonthDay
            key={date}
            date={date}
            month={month}
            data={byDate[date]}
            boxes={agenda?.boxes ?? []}
            eventOf={eventOf}
            onOpen={nav.openDay}
          />
        ))}
      </div>
      <p className="swipe-hint">Deslizá para cambiar de mes</p>
    </div>
  );
}

/** Referencias del mes. own: también lo que usa la administradora; sin él, es la profesional y ve sus turnos. */
export function MonthLegend({ boxes, own = false }) {
  return (
    <div className="legend">
      <span>
        <b className="mo-sample">3</b>
        Turnos libres ese día
      </span>
      {boxes.map((b) => (
        <span key={b.id}>
          <i className="box-dot" style={boxStyle(boxes, b.id)} />
          {own ? b.name : 'Tus turnos'}
        </span>
      ))}
      {own && (
        <span>
          <i className="sw block" />
          Uso propio
        </span>
      )}
      <span>Tocá un día para abrirlo</span>
    </div>
  );
}
