import { Link } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { useNow } from '../../../shared/hooks/useNow.js';
import { fmtDateShort, isPast, relDays, shortRange } from '../../../shared/utils/format.js';
import { isActive, useMyReservations } from '../../reservations/index.js';

/** El próximo turno de la profesional, para ir derecho a Mis reservas. children: lo que va si no tiene ninguno. */
export function NextChip({ children }) {
  const { data } = useMyReservations();
  const now = useNow();
  if (!data) return null;
  const [next] = data
    .filter((r) => isActive(r, now) && !isPast(r.date, r.end))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  if (!next) return children;
  return (
    <Link className="next-chip" to="/mis-reservas">
      <Icon name="calendar" size={18} />
      <span>
        <small>Tu próximo turno{relDays(next.date) ? ` · ${relDays(next.date)}` : ''}</small>
        <strong>
          {next.box?.name} · {fmtDateShort(next.date)} · {shortRange(next.start, next.end)}
        </strong>
      </span>
    </Link>
  );
}
