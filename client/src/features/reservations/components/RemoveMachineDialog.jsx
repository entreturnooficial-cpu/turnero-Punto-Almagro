import { HowToAsk } from '../../../shared/contact/WhatsAppLink.jsx';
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
            ? 'Equipo quitado del turno. Se le avisó por mail.'
            : `Quitamos el equipo de tu turno. Te devolvemos ${money(refund.amount)}.`,
        );
        onClose();
      },
      // Si pasó el plazo mientras miraba, la API no lo quita: que no siga diciendo cuánto se devuelve.
      onError: (err) => {
        if (err.status) preview.refetch();
      },
    });

  const error = (remove.error ?? preview.error)?.message;
  return (
    <ConfirmDialog
      open
      title="Quitar el equipo"
      okLabel="Sí, quitarlo"
      cancelLabel="No, mantener"
      danger
      busy={remove.isPending}
      okDisabled={!preview.data?.allowed || preview.isFetching || preview.isError}
      onOk={ok}
      onClose={onClose}
    >
      <p>
        <strong>{machineLabel(machine)}</strong>
      </p>
      <p className="muted small">{reservationText(reservation)}. El turno sigue en pie.</p>
      {preview.isPending && <Spinner label="Calculando la devolución…" />}
      {preview.data && !preview.error && (
        <>
          <p className="muted">
            {preview.data.rule}
            <HowToAsk text={preview.data.rule} />
          </p>
          {preview.data.allowed && (
            <div className="refund-box">
              <span>{isAdmin ? 'Se devuelve' : 'Te devolvemos'}</span>
              <strong>{money(preview.data.amount)}</strong>
            </div>
          )}
        </>
      )}
      <FormError>{error !== preview.data?.rule && error}</FormError>
    </ConfirmDialog>
  );
}
