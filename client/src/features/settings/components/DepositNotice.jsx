import { useQuery } from '@tanstack/react-query';
import { money } from '../../../shared/utils/format.js';
import { useBoxes } from '../../boxes/index.js';
import { catalogApi } from '../api/catalog.api.js';
import { parseAmount } from '../utils/amount.js';

const FIXED_WEEKS = 4; // un turno fijo

/**
 * Avisa si el monto hasta el que se puede señar no alcanza para los turnos juntos que se eligieron: esas reservas se
 * pagarían completas igual. f: el formulario de Ajustes, antes de guardarlo.
 */
export function DepositNotice({ f }) {
  const categories = useQuery({ queryKey: ['categories'], queryFn: catalogApi.categories });
  const boxes = useBoxes();
  const from = Number(f.depositFrom);
  const cap = parseAmount(f.depositCap);
  if (!(from > 1) || !Number.isFinite(cap)) return null;
  const turns = Math.max(from, FIXED_WEEKS);

  const active = [...(categories.data ?? []), ...(boxes.data ?? [])].filter((x) => x.active !== false);
  const prices = active.map((x) => x.pricePerHour).filter(Number.isFinite);
  const total = Math.max(Number(f.pricePerHour) || 0, ...prices) * Number(f.slotHours) * turns;
  if (total <= cap) return null;
  return (
    <p className="small warn-text" role="status">
      Ojo: {turns} turnos juntos pueden llegar a {money(total)} y la seña vale solo hasta {money(cap)}. Las
      reservas que pasen ese monto se van a pagar completas: subilo o dejalo vacío.
    </p>
  );
}
