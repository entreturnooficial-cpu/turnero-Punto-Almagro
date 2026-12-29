import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { money } from '../../../shared/utils/format.js';
import { useMachineRefund, useRemoveMachine } from '../hooks/useMyReservations.js';
import { machineLabel, reservationText } from '../utils/reservations.js';

/**
 * Quitar de un turno una máquina alquilada por horas (el turno sigue): muestra antes cuánto se devuelve o,
 * si ya es tarde, por qué no se puede. target = { reservation, machine }.
 */
export function RemoveMachineDialog({ target, onClose }) {
  const which = target && {
    id: target.reservation.id,
    machineId: target.machine.machine,
    start: target.machine.start,
  };
  const preview = useMachineRefund(which);
  const remove = useRemoveMachine();
  const toast = useToast();

  const ok = () =>
    remove.mutate(which, {
      onSuccess: ({ refund }) => {
        toast(`Quitaste la máquina. Te devolvemos ${money(refund.amount)}: te mandamos el detalle por mail.`);
        onClose();
      },
    });

  return (
    <ConfirmDialog
      open={Boolean(target)}
      title="Quitar la máquina"
      okLabel="Sí, quitarla"
      cancelLabel="No, mantener"
      danger
      busy={remove.isPending}
      okDisabled={!preview.data?.allowed}
      onOk={ok}
      onClose={onClose}
    >
      {target && (
        <>
          <p>
            <strong>{machineLabel(target.machine)}</strong>
          </p>
          <p className="muted small">
            {reservationText(target.reservation)}. El turno sigue en pie: se quita solo la máquina.
          </p>
          {preview.isPending && <Spinner label="Calculando la devolución…" />}
          {preview.error && <FormError>{preview.error.message}</FormError>}
          {preview.data && (
            <>
              <p className="muted">{preview.data.rule}</p>
              {preview.data.allowed && (
                <div className="refund-box">
                  <span>Te devolvemos</span>
                  <strong>{money(preview.data.amount)}</strong>
                </div>
              )}
            </>
          )}
          <FormError>{remove.error?.message}</FormError>
        </>
      )}
    </ConfirmDialog>
  );
}
