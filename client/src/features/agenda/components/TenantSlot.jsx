import { Icon } from '../../../shared/ui/Icon.jsx';
import { fmtDate, isPast, money, range, shortRange } from '../../../shared/utils/format.js';

/**
 * Un bloque de la agenda como lo ve la inquilina: libre (reservar), suyo (ir a Mis reservas)
 * u ocupado (anotarse en la lista de espera). Los horarios pasados no se tocan.
 */
export function TenantSlot({ item, box, date, pos, onBook, onMine, onWait }) {
  const cls = `slot${pos.compact ? ' compact' : ''}`;
  const time = <span className="slot-time">{shortRange(item.start, item.end)}</span>;

  if (item.kind === 'libre') {
    // Más allá de hasta cuándo se puede reservar: se ve, pero todavía no se toca.
    if (item.locked)
      return (
        <div
          className={`${cls} slot-past`}
          style={pos.style}
          title="Todavía no se puede reservar tan adelante"
        >
          {time}
          <span className="slot-label">Todavía no</span>
        </div>
      );
    if (item.past)
      return (
        <div className={`${cls} slot-past`} style={pos.style}>
          {time}
        </div>
      );
    return (
      <button
        type="button"
        className={`${cls} slot-free`}
        style={pos.style}
        onClick={() => onBook(item, box, date)}
        aria-label={`Reservar ${box.name} de ${range(item.start, item.end)} por ${money(item.price)}`}
      >
        {time}
        <span className="slot-price">{money(item.price)}</span>
        {item.extra && <span className="tag">Extra</span>}
        <span className="slot-cta">
          <Icon name="plus" size={16} />
          Reservar
        </span>
      </button>
    );
  }

  if (item.kind === 'reserva' && item.mine) {
    const status = item.reservation?.status;
    const pending = status === 'pendiente_pago';
    return (
      <button
        type="button"
        className={`${cls} slot-mine${pending ? ' is-pending' : ''}`}
        style={pos.style}
        onClick={onMine}
        aria-label={`Tu turno en ${box.name} de ${range(item.start, item.end)}. Ver mis reservas`}
      >
        {time}
        <span className="slot-label">
          {status === 'pendiente_pago' ? (
            'Esperando el pago'
          ) : (
            <>
              <Icon name="check" size={15} />
              Tu turno
            </>
          )}
        </span>
      </button>
    );
  }

  // Ocupado por otra persona (sin datos ajenos).
  if (isPast(date, item.start))
    return (
      <div className={`${cls} slot-busy`} style={pos.style}>
        {time}
        <span className="slot-label">Ocupado</span>
      </div>
    );
  return (
    <button
      type="button"
      className={`${cls} slot-busy${item.waiting ? ' is-waiting' : ''}`}
      style={pos.style}
      onClick={() => onWait(item, box, date)}
      aria-label={`${box.name} de ${range(item.start, item.end)}: ocupado. ${
        item.waiting ? 'Ya te avisamos si se libera' : 'Avisame si se libera'
      }`}
    >
      {time}
      <span className="slot-label">Ocupado</span>
      <span className="slot-cta">
        <Icon name="bellplus" size={15} />
        {item.waiting ? 'Te avisamos' : 'Avisame'}
      </span>
    </button>
  );
}

/** Una ficha en la vista por semana: las mismas acciones que en la vista por día. */
export function TenantChip({ item, box, date, onBook, onMine, onWait }) {
  const time = <b>{shortRange(item.start, item.end)}</b>;
  const where = `${box.name} el ${fmtDate(date)} de ${range(item.start, item.end)}`;

  if (item.kind === 'libre') {
    if (item.locked)
      return (
        <span className="chip chip-past is-locked" title="Todavía no se puede reservar tan adelante">
          {time}Todavía no
        </span>
      );
    if (item.past) return <span className="chip chip-past">{time}</span>;
    return (
      <button
        type="button"
        className="chip chip-free"
        onClick={() => onBook(item, box, date)}
        aria-label={`Reservar ${where} por ${money(item.price)}`}
      >
        {time}
        {money(item.price)}
      </button>
    );
  }

  if (item.kind === 'reserva' && item.mine) {
    const pending = item.reservation?.status === 'pendiente_pago';
    return (
      <button
        type="button"
        className={`chip chip-res${pending ? ' is-pending' : ''}`}
        onClick={onMine}
        aria-label={`Tu turno en ${where}. Ver mis reservas`}
      >
        {time}
        {pending ? 'Falta pagar' : 'Tu turno'}
      </button>
    );
  }

  if (isPast(date, item.start)) return <span className="chip chip-busy">{time}Ocupado</span>;
  return (
    <button
      type="button"
      className="chip chip-busy"
      onClick={() => onWait(item, box, date)}
      aria-label={`${where}: ocupado. ${item.waiting ? 'Ya te avisamos si se libera' : 'Avisame si se libera'}`}
    >
      {time}
      {item.waiting ? 'Te avisamos' : 'Ocupado'}
    </button>
  );
}
