import { Icon } from '../../../shared/ui/Icon.jsx';
import { isPast, money } from '../../../shared/utils/format.js';
import { turnText } from '../utils/texts.js';

/** Un turno en un renglón, que al tocarlo abre su detalle. tellPast: decir si ya pasó. */
export function TurnButton({ turn, amount, tellPast = false, onOpen }) {
  return (
    <button type="button" className="pay-turn" onClick={() => onOpen(turn.id)}>
      <span>
        {turnText(turn)}{' '}
        {tellPast && isPast(turn.date, turn.end) && <span className="tag warn">Ya pasó</span>}
      </span>{' '}
      {amount !== undefined && <strong>{money(amount)}</strong>}
      <Icon name="right" size={16} />
    </button>
  );
}
