import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { fmtDate, range } from '../../../shared/utils/format.js';
import { useToggleWait } from '../hooks/useAgenda.js';

/** Horario ocupado: "Avisame si se libera" o salir de la lista de espera. */
export function WaitlistDialog({ slot, onClose }) {
  const toggle = useToggleWait();
  const toast = useToast();
  const on = Boolean(slot?.waiting);

  const submit = () =>
    toggle.mutate(
      { boxId: slot.box.id, date: slot.date, start: slot.start, end: slot.end, on: !on },
      {
        onSuccess: (waiting) => {
          toast(waiting ? 'Listo: te avisamos si se libera.' : 'Saliste de la lista de espera.');
          onClose();
        },
      },
    );

  return (
    <Modal
      open={Boolean(slot)}
      title="Horario ocupado"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cerrar
          </button>
          <button
            type="button"
            className={`btn ${on ? 'btn-ghost' : 'btn-primary'}`}
            onClick={submit}
            disabled={toggle.isPending}
          >
            {toggle.isPending ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              !on && <Icon name="bellplus" size={18} />
            )}
            {on ? 'Salir de la lista' : 'Avisame si se libera'}
          </button>
        </>
      }
    >
      {slot && (
        <div className="wait-box">
          <Icon name="bellplus" size={30} />
          <p>
            <strong>
              {slot.box.name} · {fmtDate(slot.date)} · {range(slot.start, slot.end)}
            </strong>
          </p>
          <p className="muted">
            {on
              ? 'Ya estás en la lista de espera. Si se libera, te llega un mail y un aviso.'
              : 'Si alguien cancela, te mandamos un mail y un aviso para que lo reserves.'}
          </p>
          <FormError>{toggle.error?.message}</FormError>
        </div>
      )}
    </Modal>
  );
}
