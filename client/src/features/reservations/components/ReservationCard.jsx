import { Icon } from '../../../shared/ui/Icon.jsx';
import { StatusBadge } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  fmtDate,
  fmtTime,
  isPast,
  money,
  relDays,
  shortRange,
  weekday,
} from '../../../shared/utils/format.js';
import { gcalUrl, isActive, payLabel, statusKey } from '../utils/reservations.js';

/**
 * Una reserva en Mis reservas: fecha, box, estado, cuánto se pagó y lo que se puede hacer
 * (pagar por Mercado Pago lo pendiente o el saldo, cambiar de día, agendarla en Google Calendar, cancelar).
 * groupLabel: si se reservó junto con otras ("Semanal" o "Varios días").
 */
export function ReservationCard({
  r,
  style,
  now,
  groupLabel,
  onCancel,
  onPayBalance,
  onPay,
  onReschedule,
  canReschedule,
}) {
  const future = !isPast(r.date, r.start);
  const active = isActive(r, now);
  const holding = active && r.status === 'pendiente_pago';
  const pctOf = (n) => (r.total ? Math.round((n / r.total) * 100) : 0);
  const pct = pctOf(r.paid);
  const month = new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' })
    .format(new Date(`${r.date}T00:00:00Z`))
    .replace('.', '');

  const actions = [];
  if (future && holding)
    actions.push(
      <button key="pay" type="button" className="btn btn-primary btn-sm" onClick={() => onPay(r)}>
        <Icon name="lock" size={16} />
        Pagar
      </button>,
    );
  // El saldo se puede pagar siempre, también el de un turno que ya pasó.
  if (r.status === 'confirmada' && r.balance > 0)
    actions.push(
      <button key="balance" type="button" className="btn btn-primary btn-sm" onClick={() => onPayBalance(r)}>
        Pagar saldo {money(r.balance)}
      </button>,
    );
  if (future && active && !holding)
    actions.push(
      <a
        key="gcal"
        className="btn btn-ghost btn-sm"
        href={gcalUrl(r)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <Icon name="gcal" size={16} />
        Agregar a Google Calendar
      </a>,
    );
  if (future && r.status === 'confirmada' && canReschedule)
    actions.push(
      <button key="move" type="button" className="btn btn-ghost btn-sm" onClick={() => onReschedule(r)}>
        Cambiar de día
      </button>,
    );
  if (future && active)
    actions.push(
      <button key="cancel" type="button" className="btn btn-ghost btn-sm" onClick={() => onCancel(r)}>
        Cancelar
      </button>,
    );

  const holdTime = holding ? fmtTime(r.holdUntil) : null;
  return (
    <article className={`res-card${active ? '' : ' faded'}`} style={style}>
      <div className="res-date" aria-hidden="true">
        <span>{DAYS_SHORT[weekday(r.date)]}</span>
        <strong>{Number(r.date.slice(8))}</strong>
        <span>{month}</span>
      </div>
      <div className="res-info">
        <div className="res-top">
          {future && active && relDays(r.date) && <span className="when">{relDays(r.date)}</span>}
          <StatusBadge status={statusKey(r, now)} />
          {groupLabel && <span className="badge muted">{groupLabel}</span>}
        </div>
        <h3>
          <i className="box-dot" />
          <span className="sr-only">{fmtDate(r.date)} · </span>
          {r.box?.name} · {shortRange(r.start, r.end)}
        </h3>
        <p className="muted small">{payLabel(r)}</p>
        {(r.service || r.machines?.length > 0) && (
          <p className="res-extra">
            {[r.service, r.machines?.length && `Con ${r.machines.map((m) => m.name).join(', ')}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {holding && (
          <p className="small hold-note">
            {`Te guardamos el turno hasta las ${holdTime}: pagalo antes para confirmarlo.`}
          </p>
        )}
        {active && !holding && (
          <div className="paid">
            <div
              className="paid-bar"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Pagado"
            >
              <i style={{ width: `${pct}%` }} />
            </div>
            <span>
              {money(r.paid)} de {money(r.total)}
            </span>
          </div>
        )}
        {r.cancel && (
          <p className="small muted">
            {r.cancel.rule} Devolución: <strong>{money(r.cancel.refund)}</strong>
            {r.cancel.refund > 0 && (r.cancel.refunded ? ' (ya devuelta).' : ' (en proceso).')}
          </p>
        )}
        {actions.length > 0 && <div className="res-actions">{actions}</div>}
      </div>
    </article>
  );
}
