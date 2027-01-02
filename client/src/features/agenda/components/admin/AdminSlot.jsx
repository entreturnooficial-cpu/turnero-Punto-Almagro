import { Icon } from '../../../../shared/ui/Icon.jsx';
import { machineLabel } from '../../../settings/index.js';
import {
  daysBetween,
  firstName,
  fmtDate,
  isPast,
  money,
  range,
  shortRange,
  today,
} from '../../../../shared/utils/format.js';

/** Hasta cuántos días para atrás se puede cargar un turno que ya pasó. Lo mismo que controla el servidor. */
const LATE_DAYS = 365;

/** Etiqueta corta del estado de pago de una reserva para la agenda. */
function payTag(res) {
  if (res.status === 'pendiente_pago') return { text: 'Esperando el pago', warn: true };
  if (res.paid < res.total) return { text: `Saldo ${money(res.total - res.paid)}` };
  return null;
}

/**
 * Qué hace cada bloque de la agenda de la administradora: reserva (ver detalle), uso propio
 * (liberar), sin publicar (publicar) o libre (reservar para alguien, bloquear o quitar publicación). Uno que ya empezó o
 * ya pasó y quedó vacío: cargar quién lo usó. null: no se toca.
 */
function actionFor(item, date) {
  if (item.kind === 'reserva') return 'reservation';
  if (item.kind === 'bloqueo') return 'block';
  if (item.kind === 'hueco') return isPast(date, item.start) ? null : 'gap';
  if (!item.past) return 'free';
  return daysBetween(date, today()) <= LATE_DAYS ? 'late' : null;
}

/** Un bloque en la vista por día. */
export function AdminSlot({ item, box, date, pos, onAction }) {
  const cls = `slot${pos.compact ? ' compact' : ''}`;
  const time = <span className="slot-time">{shortRange(item.start, item.end)}</span>;
  const action = actionFor(item, date);
  const act = () => onAction(action, item, box, date);
  const where = `${box.name} de ${range(item.start, item.end)}`;

  if (item.kind === 'reserva') {
    const res = item.reservation;
    const tag = payTag(res);
    const pending = res.status === 'pendiente_pago';
    // Qué máquinas van y a qué hora, para saber en qué box tiene que estar cada una.
    const machines = (res.machines ?? []).map((m) => `Con ${machineLabel(m)}`);
    return (
      <button
        type="button"
        className={`${cls} slot-res${pending ? ' is-pending' : ''}`}
        style={pos.style}
        onClick={act}
        aria-label={[`${where}: reserva de ${res.tenant?.name ?? 'un profesional'}`, ...machines, tag?.text]
          .filter(Boolean)
          .join(', ')}
      >
        {time}
        <span className="slot-label">{res.tenant?.name}</span>
        {res.tenant?.profession && <span className="slot-sub">{res.tenant.profession}</span>}
        {machines.map((text) => (
          <span key={text} className="slot-machine">
            {text}
          </span>
        ))}
        {tag && <span className={`tag${tag.warn ? ' warn' : ''}`}>{tag.text}</span>}
      </button>
    );
  }
  if (item.kind === 'bloqueo') {
    return (
      <button
        type="button"
        className={`${cls} slot-block`}
        style={pos.style}
        onClick={act}
        aria-label={`${where}: uso propio`}
      >
        {time}
        <span className="slot-label">Uso propio{item.recurring ? ' · semanal' : ''}</span>
        {item.note && <span className="slot-sub">{item.note}</span>}
      </button>
    );
  }
  if (!action)
    return (
      <div className={`${cls} slot-past`} style={pos.style}>
        {time}
      </div>
    );
  if (action === 'late')
    return (
      <button
        type="button"
        className={`${cls} slot-late`}
        style={pos.style}
        onClick={act}
        aria-label={`Cargar turno en ${where}`}
      >
        {time}
        <span className="slot-cta">
          + <i>Cargar{pos.compact ? '' : ' turno'}</i>
        </span>
      </button>
    );
  if (action === 'gap')
    return (
      <button
        type="button"
        className={`${cls} slot-gap`}
        style={pos.style}
        onClick={act}
        aria-label={`Publicar ${where}`}
      >
        {time}
        <span className="slot-cta">
          <Icon name="plus" size={16} />
          Publicar
        </span>
      </button>
    );
  return (
    <button
      type="button"
      className={`${cls} slot-free`}
      style={pos.style}
      onClick={act}
      aria-label={`${where}: libre`}
    >
      {time}
      <span className="slot-label">Libre</span>
      {item.extra && <span className="tag">Extra</span>}
    </button>
  );
}

/** Una ficha en la vista semanal: mismas acciones que en la vista por día. */
export function WeekChip({ item, box, date, onAction }) {
  const t = <b>{shortRange(item.start, item.end)}</b>;
  const action = actionFor(item, date);
  const act = () => onAction(action, item, box, date);
  if (item.kind === 'reserva') {
    const pending = item.reservation.status === 'pendiente_pago';
    return (
      <button type="button" className={`chip chip-res${pending ? ' is-pending' : ''}`} onClick={act}>
        {t}
        {firstName(item.reservation.tenant?.name)}
      </button>
    );
  }
  if (item.kind === 'bloqueo')
    return (
      <button type="button" className="chip chip-block" onClick={act}>
        {t}Vos
      </button>
    );
  if (!action) return <span className="chip chip-past">{t}</span>;
  if (action === 'late')
    return (
      <button
        type="button"
        className="chip chip-past chip-late"
        onClick={act}
        aria-label={`Cargar turno en ${box.name} el ${fmtDate(date)} de ${range(item.start, item.end)}`}
      >
        {t}
        <span>
          + <i>Cargar</i>
        </span>
      </button>
    );
  if (action === 'gap')
    return (
      <button type="button" className="chip chip-gap" onClick={act}>
        {t}Publicar
      </button>
    );
  return (
    <button type="button" className="chip chip-free" onClick={act}>
      {t}Libre
    </button>
  );
}
