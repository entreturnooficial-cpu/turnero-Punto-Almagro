import { useId, useState } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { StatusBadge } from '../../../shared/ui/feedback.jsx';
import { fmtDateShort, money, moreText, needsYear, shortRange } from '../../../shared/utils/format.js';
import { statusKey } from '../utils/reservations.js';

const FIRST = 5; // los que se ven de entrada
const MORE = 10; // los que suma «Ver más»
/** Los que no se usaron dicen qué pasó, en vez del monto. */
const ENDED = { cancelada: 'Cancelada', vencida: 'Vencida' };

/** Un turno en un renglón. Al tocarlo se abre ahí mismo su tarjeta. */
function Row({ r, now, card, open, onToggle, autoFocus }) {
  const cardId = useId();
  const status = statusKey(r, now);
  const withYear = needsYear(r.date);
  return (
    <li>
      <button
        type="button"
        className="history-row"
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        autoFocus={autoFocus}
        onClick={onToggle}
      >
        <span className="history-what">
          <strong className={withYear ? 'with-year' : undefined}>
            {fmtDateShort(r.date)}
            {withYear && `/${r.date.slice(2, 4)}`}
          </strong>{' '}
          <span className="muted">
            {r.box?.name ?? 'Consultorio'} · {shortRange(r.start, r.end)}
          </span>
        </span>{' '}
        {ENDED[status] ? (
          <StatusBadge status={status} label={ENDED[status]} />
        ) : (
          <span className="history-amount">{money(r.paid)}</span>
        )}
        <Icon name="right" size={16} />
      </button>
      {open && <div id={cardId}>{card(r)}</div>}
    </li>
  );
}

/**
 * Los turnos que ya pasaron, se cancelaron o vencieron, del más nuevo al más viejo: los últimos cinco, y de a diez los demás.
 * card: cómo se arma la tarjeta de cada uno. asked: el que trajo un aviso o un mail (useAskedTurn), que se abre solo.
 */
export function ReservationHistory({ list, now, card, asked }) {
  const [shown, setShown] = useState(FIRST);
  const [added, setAdded] = useState(null); // desde cuál aparecieron con «Ver más»: ahí sigue el foco
  const [open, setOpen] = useState([]);
  const [handled, setHandled] = useState(null);

  if (asked !== handled) {
    setHandled(asked);
    const at = list.findIndex((r) => r.id === asked?.id);
    if (at >= 0) {
      setShown((n) => Math.max(n, FIRST + Math.ceil((at + 1 - FIRST) / MORE) * MORE));
      setOpen((ids) => [...ids, asked.id]);
    }
  }
  const toggle = (id) => setOpen((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const left = list.length - shown;

  return (
    <>
      <ul className="history">
        {list.slice(0, shown).map((r, i) => (
          <Row
            key={r.id}
            r={r}
            now={now}
            card={card}
            open={open.includes(r.id)}
            onToggle={() => toggle(r.id)}
            autoFocus={i === added}
          />
        ))}
      </ul>
      {left > 0 && (
        <button
          type="button"
          className="btn btn-ghost btn-block"
          onClick={() => {
            setAdded(shown);
            setShown(shown + MORE);
          }}
        >
          {moreText(left)}
        </button>
      )}
    </>
  );
}
