import { useId, useState } from 'react';
import { Modal } from '../../../../shared/ui/Modal.jsx';
import { Seg } from '../../../../shared/ui/Seg.jsx';
import { FormError, Spinner } from '../../../../shared/ui/feedback.jsx';
import { fmtDate, money, range } from '../../../../shared/utils/format.js';
import { priceForBox, quote } from '../../../settings/index.js';
import { useTenants } from '../../../tenants/index.js';
import { useAdminBook } from '../../hooks/useAdminAgenda.js';

const MANY = 8; // con más, buscar a alguien en la lista lleva un rato: se puede escribir el nombre

/** Sin tildes ni mayúsculas, para buscar. */
const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Reservar un horario libre para un profesional (por ejemplo, alguien que pagó en efectivo). Arranca sin nadie elegido y
 * sin decir cuánto cobró: le sale un mail y queda anotada la plata, así que un toque apurado no puede alcanzar.
 */
export function AdminBookDialog({ slot, settings, onClose, onDone }) {
  const formId = useId();
  const tenants = useTenants('aprobado');
  const book = useAdminBook();
  const [tenantId, setTenantId] = useState('');
  const [charge, setCharge] = useState(null);
  const [search, setSearch] = useState('');
  const list = [...(tenants.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const wanted = plain(search.trim());
  const shown = list.filter((u) => plain(u.name).includes(wanted));
  // Solo vale quien se ve elegido: si al buscar dejó de estar en la lista, no.
  const who = shown.find((u) => u.id === tenantId);
  // El precio es el arreglado con quien reserva o, si no hay, el del box. El servidor cobra lo mismo.
  const q = quote(settings, slot.start, slot.end, {
    pricePerHour: priceForBox(slot.box, settings.pricePerHour, who?.agreedPrice),
  });

  const submit = (e) => {
    e.preventDefault();
    book.mutate(
      {
        tenantId: who.id,
        boxId: slot.box.id,
        date: slot.date,
        start: slot.start,
        end: slot.end,
        charge,
        method: 'efectivo',
      },
      { onSuccess: () => onDone(who) },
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
            disabled={!who || !charge || book.isPending}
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
          <>
            {list.length > MANY && (
              <label className="field">
                <span>Buscar por nombre</span>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoComplete="off"
                />
              </label>
            )}
            <label className="field">
              <span>Profesional</span>
              <select value={who?.id ?? ''} onChange={(e) => setTenantId(e.target.value)}>
                <option value="">
                  {shown.length ? `Elegí a quién${wanted && ` (${shown.length})`}` : 'Nadie con ese nombre'}
                </option>
                {shown.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                    {u.profession ? ` · ${u.profession}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </>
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
