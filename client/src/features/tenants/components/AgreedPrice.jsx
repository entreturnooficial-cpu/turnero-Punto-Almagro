import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { money } from '../../../shared/utils/format.js';
import { isAmount, parseAmount } from '../../settings/index.js';
import { tenantsApi } from '../api/tenants.api.js';

/** La administradora arregla con una profesional cuánto paga la hora, en cualquier box, o saca el arreglo. */
function AgreedPriceDialog({ user, onClose }) {
  const formId = useId();
  const toast = useToast();
  const refresh = useRefreshAll();
  const [text, setText] = useState(user.agreedPrice ? String(user.agreedPrice) : '');
  const [problem, setProblem] = useState(null);
  const save = useMutation({
    mutationFn: (agreedPrice) => tenantsApi.updateProfile(user.id, { agreedPrice }),
    onSuccess: (_user, price) => {
      refresh();
      toast(
        price
          ? `Desde ahora ${user.name} paga ${money(price)} la hora en cualquier consultorio.`
          : `Se sacó el arreglo: ${user.name} vuelve a pagar el precio de siempre.`,
      );
      onClose();
    },
  });
  const submit = (e) => {
    e.preventDefault();
    const price = parseAmount(text);
    const ok = isAmount(price) && price > 0;
    setProblem(ok ? null : 'Poné cuánto paga la hora: un número sin centavos, de $1 o más.');
    if (ok) save.mutate(price);
  };

  return (
    <Modal
      open
      stacked
      title={`Precio arreglado con ${user.name}`}
      onClose={onClose}
      busy={save.isPending}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={save.isPending}>
            Cancelar
          </button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={save.isPending}>
            {save.isPending && <span className="spinner" aria-hidden="true" />}
            Guardar
          </button>
        </>
      }
    >
      <form id={formId} className="stack" noValidate onSubmit={submit}>
        <label className="field">
          <span>Precio por hora ($)</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Por ejemplo: 5.000"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <p className="muted small">
          Paga esto en cualquier consultorio, aunque tenga otro precio. Vale para las reservas que se hagan
          desde ahora. Los equipos se cobran aparte.
        </p>
        {user.agreedPrice && (
          <button
            type="button"
            className="link-btn"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            Sacar el arreglo
          </button>
        )}
        <FormError>{problem ?? save.error?.message}</FormError>
      </form>
    </Modal>
  );
}

/** El precio arreglado con una profesional y el botón para ponerlo o cambiarlo. Va en la lista y en su ficha. */
export function AgreedPrice({ user }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {user.agreedPrice && <strong className="agreed-price">{money(user.agreedPrice)}</strong>}
      <button
        type="button"
        className="link-btn"
        aria-label={`${user.agreedPrice ? 'Cambiar el precio arreglado' : 'Arreglar un precio'} con ${user.name}`}
        onClick={() => setOpen(true)}
      >
        {user.agreedPrice ? 'Cambiar' : 'Arreglar precio'}
      </button>
      {open && <AgreedPriceDialog user={user} onClose={() => setOpen(false)} />}
    </>
  );
}
