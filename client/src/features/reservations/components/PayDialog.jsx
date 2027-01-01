import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { openCheckout, paymentsApi } from '../../payments/checkout.js';
import { MY_RESERVATIONS_KEY } from '../hooks/useMyReservations.js';
import { reservationText } from '../utils/reservations.js';

/**
 * Ir a pagar por Mercado Pago: el saldo de una reserva confirmada (kind 'saldo') o una reserva
 * que quedó esperando el pago (kind 'reserva'). turns: las que se pagan juntas, each lo que se paga por cada una.
 */
export function PayDialog({ turns, each, kind, onClose }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [state, setState] = useState({ busy: false, error: null });
  const [reservation] = turns;
  const amount = each * turns.length;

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
      // Puede que ya no haya nada que pagar (venció, o lo cobró la administración): que la lista muestre lo último.
      if (err.status) qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
    }
  };

  const more = turns.length - 1;
  return (
    <ConfirmDialog
      open
      title={kind === 'saldo' ? 'Pagar saldo' : 'Pagar reserva'}
      okLabel={`Pagar ${money(amount)}`}
      busy={state.busy}
      onOk={go}
      onClose={onClose}
    >
      <div className="pay-box">
        {more > 0 && (
          <p>
            <strong>
              {reservation.payType === 'total' ? 'Pago total' : 'Seña'} de {turns.length} turnos
            </strong>{' '}
            · {turns.length} × {money(each)}
          </p>
        )}
        <p className="muted">
          {reservationText(reservation)}
          {more > 0 && (more > 1 ? ` y ${more} turnos más` : ' y 1 turno más')}
        </p>
        <p className="pay-amount">{money(amount)}</p>
        <p className="small muted">Te llevamos a Mercado Pago para pagar con tarjeta o dinero en cuenta.</p>
        <FormError>{state.error}</FormError>
      </div>
    </ConfirmDialog>
  );
}
