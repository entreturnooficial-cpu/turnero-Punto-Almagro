import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import {
  addMonths,
  fmtDateShort,
  fmtMonth,
  localNow,
  money,
  monthName,
  moreText,
  today,
} from '../../../shared/utils/format.js';
import { matches } from '../../../shared/utils/search.js';
import { METHOD } from '../../reservations/index.js';
import { paymentsApi } from '../api/payments.api.js';
import { NOBODY, whatText } from '../utils/texts.js';
import { TurnButton } from './TurnButton.jsx';

const PAGE = 20; // los renglones que se ven de una vez
const MANY = 10; // con más, se puede buscar por nombre

/** Uno de los dos números del mes. Entra entero en su cuadro: la letra se achica según cuántas cifras tiene. */
function Sum({ label, amount }) {
  const text = money(amount);
  return (
    <div>
      <dt>{label}</dt>
      <dd style={{ '--chars': text.length }}>{text}</dd>
    </div>
  );
}

/** Un pago o una devolución. Abre el detalle de su turno o, si son varios, los muestra para elegir cuál. */
function Entry({ entry, onOpen }) {
  const [open, setOpen] = useState(false);
  const { type, amount, at, tenant, turns } = entry;
  const many = turns.length > 1;
  const content = (
    <span className="ledger-entry">
      <span>
        <strong>{tenant?.name ?? NOBODY}</strong>{' '}
        <strong className={`ledger-amount ${type}`}>
          <span className="sr-only">{type === 'in' ? 'Entró' : 'Se devolvió'} </span>
          <span aria-hidden="true">{type === 'in' ? '+' : '−'} </span>
          {money(amount)}
        </strong>
      </span>{' '}
      <span className="muted">
        <span>
          {whatText(entry)} · <span className="nowrap">{METHOD[entry.method]}</span>
        </span>{' '}
        <span>{fmtDateShort(localNow(new Date(at)).date)}</span>
      </span>
    </span>
  );
  // El de un pago que no correspondía no tiene turno: no abre nada.
  if (!turns.length)
    return (
      <li>
        <div className="ledger-row">{content}</div>
      </li>
    );
  return (
    <li>
      <button
        type="button"
        className="ledger-row"
        aria-expanded={many ? open : undefined}
        onClick={() => (many ? setOpen(!open) : onOpen(turns[0].id))}
      >
        {content}
        <Icon name="right" size={16} />
      </button>
      {open && (
        <ul className="ledger-turns">
          {turns.map((t) => (
            <li key={t.id}>
              <TurnButton turn={t} amount={t.amount} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * Pagos → Lo que entró y lo que se devolvió, mes por mes. Cuenta el día en que se movió la plata (el Resumen, en cambio,
 * cuenta por la fecha del turno). Lo que se pagó junto va en un renglón, como se ve en Mercado Pago.
 */
export function LedgerSection({ onOpen }) {
  const titleId = useId();
  const current = today().slice(0, 7);
  const [month, setMonth] = useState(current);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const q = useQuery({
    queryKey: ['payments-history', month],
    queryFn: () => paymentsApi.history(month),
    refetchInterval: 60_000,
  });
  const move = (n) => {
    setMonth(addMonths(month, n).slice(0, 7));
    setLimit(PAGE);
  };

  const entries = q.data?.entries ?? [];
  const searching = entries.length > MANY;
  const found = searching ? entries.filter((e) => matches(e.tenant?.name ?? NOBODY, search)) : entries;
  const left = found.length - limit;
  const inMonth = `En ${monthName(Number(month.slice(5)) - 1)}`;

  return (
    <section className="ledger" aria-labelledby={titleId}>
      <h2 id={titleId} className="section-title">
        Lo que entró y lo que se devolvió
      </h2>
      <div className="panel">
        <div className="ledger-month">
          <button type="button" className="icon-btn round" aria-label="Mes anterior" onClick={() => move(-1)}>
            <Icon name="left" />
          </button>
          <strong aria-live="polite">{fmtMonth(month)}</strong>
          <button
            type="button"
            className="icon-btn round"
            aria-label="Mes siguiente"
            disabled={month >= current}
            onClick={() => move(1)}
          >
            <Icon name="right" />
          </button>
        </div>
        <p className="small muted center">
          Va por el día en que se pagó (en efectivo, el día en que lo anotaste), no por el del turno. Lo de
          Mercado Pago, sin descontar su comisión.
        </p>
        {q.isPending && (
          <div className="ledger-wait">
            <Spinner label="Cargando el mes…" />
          </div>
        )}
        {q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
        {q.data && (
          <>
            <dl className="ledger-sums">
              <Sum label="Entró" amount={q.data.in} />
              <Sum label="Se devolvió" amount={q.data.out} />
            </dl>
            {searching && (
              <input
                type="text"
                inputMode="search"
                autoComplete="off"
                aria-label="Buscar por nombre"
                placeholder="Buscar por nombre"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(PAGE);
                }}
              />
            )}
            {found.length > 0 ? (
              <ul className="ledger-list">
                {found.slice(0, limit).map((e) => (
                  <Entry key={e.id} entry={e} onOpen={onOpen} />
                ))}
              </ul>
            ) : (
              <p className="muted center ledger-none">
                {entries.length
                  ? `${inMonth} no hay nada de «${search.trim()}».`
                  : `${inMonth} ${month === current ? 'todavía ' : ''}no entró ni se devolvió nada.`}
              </p>
            )}
            {left > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-block"
                onClick={() => setLimit(limit + PAGE)}
              >
                {moreText(left)}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
