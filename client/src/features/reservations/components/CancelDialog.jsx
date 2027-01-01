import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { money } from '../../../shared/utils/format.js';
import { useCancelReservation, useRefundPreview } from '../hooks/useMyReservations.js';
import { reservationText } from '../utils/reservations.js';

/** Cancelar una reserva mostrando antes cuánto se devuelve si se cancela hoy. */
export function CancelDialog({ reservation, onClose }) {
  const preview = useRefundPreview(reservation?.id);
  const cancel = useCancelReservation();
  const toast = useToast();

  const ok = () =>
    cancel.mutate(reservation.id, {
      onSuccess: ({ refund }) => {
        toast(
          refund.amount > 0
            ? `Reserva cancelada. Te devolvemos ${money(refund.amount)}: te mandamos el detalle por mail.`
            : 'Reserva cancelada.',
        );
        onClose();
      },
    });

  return (
    <ConfirmDialog
      open={Boolean(reservation)}
      title="Cancelar reserva"
      okLabel="Sí, cancelar"
      cancelLabel="No, mantener"
      danger
      busy={cancel.isPending}
      okDisabled={!preview.data}
      onOk={ok}
      onClose={onClose}
    >
      {reservation && (
        <>
          <p>
            <strong>{reservationText(reservation)}</strong>
          </p>
          {preview.isPending && <Spinner label="Calculando la devolución…" />}
          {preview.error && <FormError>{preview.error.message}</FormError>}
          {preview.data && (
            <>
              <p className="muted">{preview.data.rule}</p>
              {preview.data.note && <p className="small warn-text">{preview.data.note}</p>}
              <div className="refund-box">
                <span>Te devolvemos</span>
                <strong>{money(preview.data.amount)}</strong>
              </div>
            </>
          )}
          <FormError>{cancel.error?.message}</FormError>
        </>
      )}
    </ConfirmDialog>
  );
}
