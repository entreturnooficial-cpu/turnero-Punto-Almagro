import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { openCheckout, paymentsApi } from '../../payments/checkout.js';
import { reservationText } from '../utils/reservations.js';

/**
 * Ir a pagar por Mercado Pago: el saldo de una reserva confirmada (kind 'saldo') o una reserva
 * que quedó esperando el pago (kind 'reserva').
 */
export function PayDialog({ reservation, kind, amount, onClose }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ busy: false, error: null });

  const go = async () => {
    setState({ busy: true, error: null });
    try {
      const checkout =
        kind === 'saldo'
          ? await paymentsApi.balance(reservation.id)
          : await paymentsApi.checkoutForBooking(reservation.id);
      openCheckout(checkout, navigate);
    } catch (err) {
      setState({ busy: false, error: err.message });
    }
  };

  return (
    <ConfirmDialog
      open={Boolean(reservation)}
      title={kind === 'saldo' ? 'Pagar saldo' : 'Pagar reserva'}
      okLabel={`Pagar ${money(amount ?? 0)}`}
      busy={state.busy}
      onOk={go}
      onClose={onClose}
    >
      {reservation && (
        <div className="pay-box">
          <p className="muted">{reservationText(reservation)}</p>
          <p className="pay-amount">{money(amount)}</p>
          <p className="small muted">Te llevamos a Mercado Pago para pagar con tarjeta o dinero en cuenta.</p>
          <FormError>{state.error}</FormError>
        </div>
      )}
    </ConfirmDialog>
  );
}
