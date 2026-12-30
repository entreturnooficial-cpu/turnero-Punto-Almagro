import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { money } from '../../../shared/utils/format.js';
import { machineLabel } from '../../settings/index.js';
import { useMachineRefund, useRemoveMachine } from '../hooks/useMyReservations.js';
import { reservationText } from '../utils/reservations.js';

/**
 * Quitar de un turno una máquina alquilada por horas, mostrando antes cuánto vuelve. El turno sigue en pie.
 * La usan la profesional (si está a tiempo) y la administradora (siempre; isAdmin).
 */
export function RemoveMachineDialog({ reservation, machine, isAdmin = false, onClose }) {
  const rental = { id: reservation.id, machineId: machine.machine, start: machine.start };
  const preview = useMachineRefund(rental);
  const remove = useRemoveMachine();
  const toast = useToast();

  const ok = () =>
    remove.mutate(rental, {
      onSuccess: ({ refund }) => {
        toast(
          isAdmin
            ? 'Máquina quitada del turno. Se le avisó por mail.'
            : `Quitamos la máquina de tu turno. Te devolvemos ${money(refund.amount)}.`,
        );
        onClose();
      },
    });

  return (
    <ConfirmDialog
      open
      title="Quitar la máquina"
      okLabel="Sí, quitarla"
      cancelLabel="No, mantener"
      danger
      busy={remove.isPending}
      okDisabled={!preview.data?.allowed}
      onOk={ok}
      onClose={onClose}
    >
      <p>
        <strong>{machineLabel(machine)}</strong>
      </p>
      <p className="muted small">{reservationText(reservation)}. El turno sigue en pie.</p>
      {preview.isPending && <Spinner label="Calculando la devolución…" />}
      {preview.error && <FormError>{preview.error.message}</FormError>}
      {preview.data && (
        <>
          <p className="muted">{preview.data.rule}</p>
          {preview.data.allowed && (
            <div className="refund-box">
              <span>{isAdmin ? 'Se devuelve' : 'Te devolvemos'}</span>
              <strong>{money(preview.data.amount)}</strong>
            </div>
          )}
        </>
      )}
      <FormError>{remove.error?.message}</FormError>
    </ConfirmDialog>
  );
}
