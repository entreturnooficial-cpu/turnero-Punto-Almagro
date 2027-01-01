import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { money } from '../../../shared/utils/format.js';
import { useCancelReservation, useRefundPreview } from '../hooks/useMyReservations.js';
import { reservationText } from '../utils/reservations.js';

/**
 * Cancelar una reserva mostrando antes cuánto se devuelve si se cancela hoy. Se cancela por ese monto: si mientras miraba
 * pasó a ser otro, se muestra el nuevo y lo tiene que confirmar de nuevo.
 */
export function CancelDialog({ reservation, onClose }) {
  const toast = useToast();
  const preview = useRefundPreview(reservation.id);
  const cancel = useCancelReservation(({ refund }) =>
    toast(
      refund.amount > 0
        ? `Reserva cancelada. Te devolvemos ${money(refund.amount)}: te mandamos el detalle por mail.`
        : 'Reserva cancelada.',
    ),
  );

  const ok = () =>
    cancel.mutate(
      { id: reservation.id, refund: preview.data.amount },
      {
        onSuccess: onClose,
        onError: (err) => {
          if (err.status) preview.refetch();
        },
      },
    );

  return (
    <ConfirmDialog
      open
      title="Cancelar reserva"
      okLabel="Sí, cancelar"
      cancelLabel="No, mantener"
      danger
      busy={cancel.isPending}
      okDisabled={!preview.data || preview.isFetching || preview.isError}
      onOk={ok}
      onClose={onClose}
    >
      <p>
        <strong>{reservationText(reservation)}</strong>
      </p>
      {preview.isPending && <Spinner label="Calculando la devolución…" />}
      {preview.data && !preview.error && (
        <>
          <p className="muted">{preview.data.rule}</p>
          {preview.data.note && <p className="small warn-text">{preview.data.note}</p>}
          <div className="refund-box">
            <span>Te devolvemos</span>
            <strong>{money(preview.data.amount)}</strong>
          </div>
        </>
      )}
      <FormError>{(cancel.error ?? preview.error)?.message}</FormError>
    </ConfirmDialog>
  );
}
