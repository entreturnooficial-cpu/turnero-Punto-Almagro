import { useId, useState } from 'react';
import { Modal } from '../../../../shared/ui/Modal.jsx';
import { FormError, Spinner } from '../../../../shared/ui/feedback.jsx';
import { fmtDate, money, range } from '../../../../shared/utils/format.js';
import { priceForBox, quote } from '../../../settings/index.js';
import { useTenants } from '../../../tenants/index.js';
import { useAdminBook } from '../../hooks/useAdminAgenda.js';

function Seg({ label, name, options, value, onChange }) {
  const labelId = useId();
  return (
    <div className="field">
      <span id={labelId}>{label}</span>
      <div className="seg wide" role="radiogroup" aria-labelledby={labelId}>
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** Reservar un horario libre para un profesional (por ejemplo, alguien que pagó en efectivo). */
export function AdminBookDialog({ slot, settings, onClose, onDone }) {
  const formId = useId();
  const tenants = useTenants('aprobado');
  const book = useAdminBook();
  const [tenantId, setTenantId] = useState('');
  const [charge, setCharge] = useState('total');
  const list = tenants.data ?? [];
  const chosen = tenantId || list[0]?.id;
  const who = list.find((u) => u.id === chosen);
  // El precio es el del box, si tiene uno propio; si no, el de la categoría de quien reserva (o el
  // general). El servidor cobra lo mismo.
  const q = quote(settings, slot.start, slot.end, {
    pricePerHour: priceForBox(slot.box, who?.category?.pricePerHour ?? settings.pricePerHour),
  });

  const submit = (e) => {
    e.preventDefault();
    book.mutate(
      {
        tenantId: chosen,
        boxId: slot.box.id,
        date: slot.date,
        start: slot.start,
        end: slot.end,
        charge,
        method: 'efectivo',
      },
      { onSuccess: () => onDone(list.find((u) => u.id === chosen)) },
    );
  };

  return (
    <Modal
      open
      title="Reservar para un profesional"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={!chosen || book.isPending}
          >
            {book.isPending && <span className="spinner" aria-hidden="true" />}
            Reservar
          </button>
        </>
      }
    >
      <form id={formId} className="stack" noValidate onSubmit={submit}>
        <p className="muted">
          {slot.box.name} · {fmtDate(slot.date)} · {range(slot.start, slot.end)} ·{' '}
          <strong>{money(q.total)}</strong>
        </p>
        {tenants.isPending ? (
          <Spinner label="Cargando profesionales…" />
        ) : list.length ? (
          <label className="field">
            <span>Profesional</span>
            <select value={chosen} onChange={(e) => setTenantId(e.target.value)}>
              {list.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.profession ? ` · ${u.profession}` : ''}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="empty">Todavía no hay profesionales aprobados.</p>
        )}
        <Seg
          label="¿Qué te pagó en efectivo?"
          name="charge"
          value={charge}
          onChange={setCharge}
          options={[
            ['total', `Todo · ${money(q.total)}`],
            ['sena', `Seña · ${money(q.deposit)}`],
            ['nada', 'Todavía nada'],
          ]}
        />
        <p className="small muted">
          Al profesional le llega un mail con la reserva. Lo que falte lo puede pagar por Mercado Pago desde
          Mis reservas.
        </p>
        <FormError>{tenants.error?.message ?? book.error?.message}</FormError>
      </form>
    </Modal>
  );
}
