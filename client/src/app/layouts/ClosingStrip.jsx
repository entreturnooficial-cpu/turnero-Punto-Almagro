import { useBranding } from '../../shared/branding/useBranding.js';
import { ClosingSign } from '../../shared/closing/ClosingSign.jsx';
import { isOn, onDay } from '../../shared/closing/closing.js';
import { useNow } from '../../shared/hooks/useNow.js';
import { isPast } from '../../shared/utils/format.js';
import { isActive, useMyReservations } from '../../features/reservations/index.js';
import { useSettings } from '../../features/settings/index.js';

const MANY = 3; // más días que estos no se nombran uno por uno

/**
 * «Cerramos» no es «tu turno se cancela»: a quien ya tiene uno antes de que vuelvan se le dice que sigue en pie. Hasta el día
 * que vuelven (back) y no hasta to: después pueden venir otros días cerrados.
 */
function standing(reservations, { from, to, back }, now) {
  const isShut = ({ date }) => from <= date && (back ? date < back : date <= to);
  const turns = reservations.filter((r) => isActive(r, now) && isShut(r) && !isPast(r.date, r.end));
  if (!turns.length) return '';
  const days = [...new Set(turns.map((r) => r.date))].sort();
  const which =
    days.length > MANY ? 'de esos días' : `del ${new Intl.ListFormat('es').format(days.map(onDay))}`;
  return turns.length === 1
    ? `Tu turno ${which} sigue en pie.`
    : `Tus ${turns.length} turnos ${which} siguen en pie.`;
}

/** Para quien puede reservar: si ya puede para cuando vuelvan, y qué pasa con los turnos que ya tiene. */
function TenantSign({ notice }) {
  const now = useNow();
  const { data = [] } = useMyReservations();
  const canBook = useSettings().data?.canCharge !== false; // sin Mercado Pago conectado no se puede reservar
  return <ClosingSign notice={notice} inviting={canBook} more={standing(data, notice, now)} />;
}

/**
 * Arriba de la agenda de la profesional (y de la espera a que aprueben su cuenta), el cartel de los días que cierra la
 * administradora. Está siempre, aunque quede vacío: la portada mide desde acá hasta abajo (useFill), y el cartel puede
 * llegar después.
 */
export function ClosingStrip({ approved }) {
  const { notice } = useBranding();
  useNow(60_000); // si la página queda abierta, a la medianoche «hoy» es otro día
  return (
    <div className="closing-strip">
      {isOn(notice) && (approved ? <TenantSign notice={notice} /> : <ClosingSign notice={notice} />)}
    </div>
  );
}
