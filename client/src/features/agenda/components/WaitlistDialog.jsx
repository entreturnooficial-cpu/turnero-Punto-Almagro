import { useState } from 'react';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { fmtDate, range } from '../../../shared/utils/format.js';
import { useToggleWait } from '../hooks/useAgenda.js';

/** Lo que queda hecho. count: cuántos horarios espera de los que pidió. */
function doneText({ waiting, count }, scope) {
  if (!waiting)
    return scope === 'turno'
      ? 'Saliste de la lista de espera.'
      : 'Listo: ya no te avisamos de esos horarios.';
  return count > 1
    ? `Listo: te avisamos si se libera alguno de esos ${count} horarios.`
    : 'Listo: te avisamos si se libera.';
}

/**
 * Horario ocupado: "Avisame si se libera" o salir de la lista de espera. Si ese día o esa semana hay otros, se elige si es
 * solo ese o todos. slot = { box, date, start, end, waiting, scopes } (scopes: utils/wait-scopes.js). Mientras se guarda no
 * se cierra: si fallaba, se iba creyendo que le iban a avisar.
 */
export function WaitlistDialog({ slot, onClose }) {
  const toggle = useToggleWait();
  const toast = useToast();
  const [scope, setScope] = useState('turno');
  const on = Boolean(slot?.waiting);
  const choose = slot?.scopes.length > 1;
  const title = !choose ? 'Horario ocupado' : on ? 'Dejar de esperar' : '¿Qué horario te sirve?';
  const note = on
    ? 'Ya estás en la lista de espera. Si se libera, te llega un mail y un aviso.'
    : 'Si alguien cancela, te mandamos un mail y un aviso para que lo reserves.';

  const submit = () =>
    toggle.mutate(
      {
        boxId: slot.box.id,
        date: slot.date,
        start: slot.start,
        end: slot.end,
        on: !on,
        ...(scope !== 'turno' && { scope }),
      },
      {
        onSuccess: (result) => {
          toast(doneText(result, scope));
          onClose();
        },
      },
    );

  return (
    <Modal
      open={Boolean(slot)}
      title={title}
      onClose={onClose}
      busy={toggle.isPending}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={toggle.isPending}>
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
      {slot && !choose && (
        <div className="wait-box">
          <Icon name="bellplus" size={30} />
          <p>
            <strong>
              {slot.box.name} · {fmtDate(slot.date)} · {range(slot.start, slot.end)}
            </strong>
          </p>
          <p className="muted">{note}</p>
        </div>
      )}
      {choose && (
        <>
          <p className="muted wait-note">
            <strong>{slot.box.name}</strong>. {note}
          </p>
          <div className="wait-scopes" role="radiogroup" aria-label={title}>
            {slot.scopes.map((o) => (
              <label key={o.scope} className={`check-card${scope === o.scope ? ' on' : ''}`}>
                <input
                  type="radio"
                  name="wait-scope"
                  value={o.scope}
                  checked={scope === o.scope}
                  onChange={() => setScope(o.scope)}
                />
                <span>
                  <strong>{o.title}</strong>
                  <small>{o.text}</small>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      <FormError>{toggle.error?.message}</FormError>
    </Modal>
  );
}
