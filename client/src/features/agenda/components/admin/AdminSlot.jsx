import { Icon } from '../../../../shared/ui/Icon.jsx';
import { isPast, money, range, shortRange } from '../../../../shared/utils/format.js';

const firstName = (name = '') => name.split(' ')[0];

/** "Con Sculp" o "Con Sculp de 10 a 12 h", para saber dónde tiene que estar cada máquina. */
const machinesText = (res) =>
  (res.machines ?? []).map((m) =>
    m.end ? `Con ${m.name} de ${shortRange(m.start, m.end)}` : `Con ${m.name}`,
  );

/** Etiqueta corta del estado de pago de una reserva para la agenda. */
function payTag(res) {
  if (res.status === 'pendiente_pago') return { text: 'Esperando el pago', warn: true };
  if (res.paid < res.total) return { text: `Saldo ${money(res.total - res.paid)}` };
  return null;
}

/**
 * Qué hace cada bloque de la agenda de la administradora: reserva (ver detalle), uso propio
 * (liberar), sin publicar (publicar) o libre (reservar para alguien, bloquear o quitar publicación).
 */
function actionFor(item) {
  if (item.kind === 'reserva') return 'reservation';
  if (item.kind === 'bloqueo') return 'block';
  if (item.kind === 'hueco') return 'gap';
  return item.past ? null : 'free';
}

/** Un bloque en la vista por día. */
export function AdminSlot({ item, box, date, pos, onAction }) {
  const cls = `slot${pos.compact ? ' compact' : ''}`;
  const time = <span className="slot-time">{shortRange(item.start, item.end)}</span>;
  const act = () => onAction(actionFor(item), item, box, date);
  const where = `${box.name} de ${range(item.start, item.end)}`;

  if (item.kind === 'reserva') {
    const res = item.reservation;
    const tag = payTag(res);
    const pending = res.status === 'pendiente_pago';
    const machines = machinesText(res);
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
          <span key={text} className="slot-sub slot-machine">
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
  if (item.kind === 'hueco') {
    if (isPast(date, item.start))
      return (
        <div className={`${cls} slot-past`} style={pos.style}>
          {time}
        </div>
      );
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
  }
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
  const act = () => onAction(actionFor(item), item, box, date);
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
  const past = item.kind === 'hueco' ? isPast(date, item.start) : item.past;
  if (past) return <span className="chip chip-past">{t}</span>;
  if (item.kind === 'hueco')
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
