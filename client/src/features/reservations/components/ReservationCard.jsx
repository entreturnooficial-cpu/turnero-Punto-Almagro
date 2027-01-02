import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { StatusBadge } from '../../../shared/ui/feedback.jsx';
import {
  DAYS_SHORT,
  daysText,
  fmtDate,
  fmtTime,
  isPast,
  money,
  needsYear,
  relDays,
  shortRange,
  weekday,
} from '../../../shared/utils/format.js';
import { isRented, machineLabel } from '../../settings/index.js';
import { turnAnchor } from '../hooks/useAskedTurn.js';
import { gcalUrl, isActive, payLabel, statusKey } from '../utils/reservations.js';

/**
 * Una reserva en Mis reservas: fecha, box, estado, cuánto se pagó y lo que se puede hacer
 * (pagar por Mercado Pago lo pendiente o el saldo, cambiar de día, agendarla en Google Calendar, cancelar).
 * Si la administración la pasó de box por un imprevisto (needsAnswer), pregunta si le sirve: la puede
 * confirmar, elegir otro día o cancelar.
 * Mientras está en curso dice «Ahora» y ya no se puede cambiar ni cancelar.
 * moves: los cambios de día que le quedan y si todavía está a tiempo (moveRules); sin esto, no se ofrece.
 * Las máquinas alquiladas por horas van en su renglón, con «Quitar» (onRemoveMachine).
 * groupLabel: si se reservó junto con otras ("Semanal" o "Varios días").
 * lit: la marca un momento, al llegar hasta ella desde un aviso o un mail (useAskedTurn).
 * onPayBalance: sin esto (el consultorio no tiene conectado su Mercado Pago), el saldo no se ofrece pagar: se arregla aparte.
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
  canBook = true,
  moves,
  onRemoveMachine,
  onConfirmBox,
  confirming,
  boxName,
  lit = false,
}) {
  const future = !isPast(r.date, r.start);
  const active = isActive(r, now);
  const ongoing = active && !future && !isPast(r.date, r.end);
  const holding = active && r.status === 'pendiente_pago';
  const asking = r.needsAnswer && future;
  const canMove = future && r.status === 'confirmada' && !asking && moves?.left > 0;
  const pctOf = (n) => (r.total ? Math.round((n / r.total) * 100) : 0);
  const pct = pctOf(r.paid);
  const month = new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' })
    .format(new Date(`${r.date}T00:00:00Z`))
    .replace('.', '');

  const actions = [];
  // La que espera el pago se puede pagar mientras dure el plazo, aunque el turno ya haya empezado.
  if (holding)
    actions.push(
      <button key="pay" type="button" className="btn btn-primary btn-sm" onClick={() => onPay(r)}>
        <Icon name="lock" size={16} />
        Pagar
      </button>,
    );
  // El saldo se puede pagar siempre, también el de un turno que ya pasó.
  const owes = r.status === 'confirmada' && r.balance > 0;
  if (owes && onPayBalance)
    actions.push(
      <button key="balance" type="button" className="btn btn-primary btn-sm" onClick={() => onPayBalance(r)}>
        Pagar saldo {money(r.balance)}
      </button>,
    );
  if (future && active && !holding && !asking)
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
  if (asking)
    actions.unshift(
      <button
        key="confirm"
        type="button"
        className="btn btn-primary btn-sm"
        disabled={confirming}
        onClick={() => onConfirmBox(r)}
      >
        Confirmar cambio
      </button>,
    );
  if ((canMove && !moves.late) || (canBook && asking))
    actions.push(
      <button key="move" type="button" className="btn btn-ghost btn-sm" onClick={() => onReschedule(r)}>
        {asking ? 'Elegir otro día' : 'Cambiar de día'}
      </button>,
    );
  if (future && active)
    actions.push(
      <button key="cancel" type="button" className="btn btn-ghost btn-sm" onClick={() => onCancel(r)}>
        {asking ? 'Cancelar turno' : 'Cancelar'}
      </button>,
    );

  const wholeTurn = (r.machines ?? []).filter((m) => !isRented(m)).map((m) => m.name);
  const rented = (r.machines ?? []).filter(isRented);

  const holdTime = holding ? fmtTime(r.holdUntil) : null;
  const when = ongoing ? 'Ahora' : future && active && relDays(r.date);
  return (
    <article
      id={turnAnchor(r.id)}
      className={`res-card${active ? '' : ' faded'}${asking ? ' ask' : ''}${lit ? ' lit' : ''}`}
      style={style}
      tabIndex={-1}
    >
      <div className="res-date" aria-hidden="true">
        <span>{DAYS_SHORT[weekday(r.date)]}</span>
        <strong>{Number(r.date.slice(8))}</strong>
        <span>{month}</span>
        {needsYear(r.date) && <span>{r.date.slice(0, 4)}</span>}
      </div>
      <div className="res-info">
        <div className="res-top">
          {when && <span className="when">{when}</span>}
          <StatusBadge status={statusKey(r, now)} />
          {groupLabel && <span className="badge muted">{groupLabel}</span>}
        </div>
        <h3>
          <i className="box-dot" />
          <span className="sr-only">
            {fmtDate(r.date)}
            {needsYear(r.date) && ` de ${r.date.slice(0, 4)}`} ·{' '}
          </span>
          {r.box?.name} · {shortRange(r.start, r.end)}
        </h3>
        <p className="muted small">{payLabel(r)}</p>
        {(r.service || wholeTurn.length > 0) && (
          <p className="res-extra">
            {[r.service, wholeTurn.length > 0 && `Con ${wholeTurn.join(', ')}`].filter(Boolean).join(' · ')}
          </p>
        )}
        {rented.map((m) => (
          <p key={`${m.machine}-${m.start}`} className="res-extra res-machine">
            <span>
              Con {machineLabel(m)} · {money(m.amount)}
            </span>
            {future && r.status === 'confirmada' && (
              <button
                type="button"
                className="inline-link"
                aria-label={`Quitar ${machineLabel(m)}`}
                onClick={() => onRemoveMachine(r, m)}
              >
                Quitar
              </button>
            )}
          </p>
        ))}
        {asking && (
          <p className="small">
            Tuvimos un imprevisto y te cambiamos el turno. Antes era{' '}
            <strong>
              {boxName ?? 'en otro consultorio'} · {fmtDate(r.boxChange.from.date)} ·{' '}
              {shortRange(r.boxChange.from.start, r.boxChange.from.end)}
            </strong>
            . Si no te sirve, podés {canBook && 'elegir otro día o '}cancelarlo
            {r.paid > 0 && ' y te devolvemos todo lo que pagaste'}.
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
        {owes && !onPayBalance && (
          <p className="small muted">
            El saldo ({money(r.balance)}) arreglalo con la administración: por ahora no se puede pagar por
            Mercado Pago.{' '}
            <WhatsAppLink
              className="inline-link"
              about={`Te escribo por el saldo de mi turno del ${fmtDate(r.date).toLowerCase()}.`}
            >
              Escribirle por WhatsApp
            </WhatsAppLink>
          </p>
        )}
        {canMove && moves.late && (
          <p className="small muted">
            Ya no se puede cambiar de día: se podía hasta {daysText(moves.days)} antes.
          </p>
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
