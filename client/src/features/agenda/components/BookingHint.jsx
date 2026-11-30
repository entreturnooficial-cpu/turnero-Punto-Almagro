import { useState } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';

const KEY = 'onzari-ayuda-reservar';

function seen() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Ayuda de tres pasos para la primera vez; se oculta para siempre al cerrarla. */
export function BookingHint() {
  const [hidden, setHidden] = useState(seen);
  if (hidden) return null;
  const hide = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* sin almacenamiento: se oculta solo por esta vez */
    }
    setHidden(true);
  };
  return (
    <div className="hint">
      <ol>
        <li>
          <b>1</b>Tocá un horario libre
        </li>
        <li>
          <b>2</b>Elegí cuánto pagar y pagalo por Mercado Pago
        </li>
        <li>
          <b>3</b>¡Listo! Te llega la confirmación por mail
        </li>
      </ol>
      <button type="button" className="icon-btn" onClick={hide} aria-label="Ocultar ayuda">
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
