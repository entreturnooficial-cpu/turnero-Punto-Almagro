import { Link } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useNow } from '../../../shared/hooks/useNow.js';
import { fmtDateShort, fmtTime, isPast, relDays, shortRange } from '../../../shared/utils/format.js';
import { isActive, useMyReservations } from '../../reservations/index.js';

/**
 * El próximo turno de la profesional, para ir derecho a Mis reservas. Si hay uno sin pagar, ese: se libera en minutos.
 * children: lo que va si no tiene ninguno.
 */
export function NextChip({ children }) {
  const { data } = useMyReservations();
  const now = useNow();
  if (!data) return null;
  const active = data
    .filter((r) => isActive(r, now) && !isPast(r.date, r.end))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const unpaid = active.find((r) => r.status === 'pendiente_pago');
  const next = unpaid ?? active[0];
  if (!next) return children;
  return (
    <Link className={`next-chip${unpaid ? ' is-pending' : ''}`} to="/mis-reservas">
      <Icon name={unpaid ? 'clock' : 'calendar'} size={18} />
      <span>
        <small>
          {unpaid
            ? `Falta pagarlo: te lo guardamos hasta las ${fmtTime(unpaid.holdUntil)}`
            : `Tu próximo turno${relDays(next.date) ? ` · ${relDays(next.date)}` : ''}`}
        </small>
        <strong>
          {next.box?.name} · {fmtDateShort(next.date)} · {shortRange(next.start, next.end)}
        </strong>
      </span>
    </Link>
  );
}
