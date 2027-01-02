import { useId, useState } from 'react';
import { Modal } from '../../../../shared/ui/Modal.jsx';
import { Seg } from '../../../../shared/ui/Seg.jsx';
import { ErrorState, FormError, Spinner } from '../../../../shared/ui/feedback.jsx';
import {
  fmtDate,
  isPast,
  money,
  monthName,
  needsYear,
  range,
  today,
} from '../../../../shared/utils/format.js';
import { matches } from '../../../../shared/utils/search.js';
import { priceForBox, quote } from '../../../settings/index.js';
import { useTenants } from '../../../tenants/index.js';
import { useAdminBook } from '../../hooks/useAdminAgenda.js';

const MANY = 8; // con más, buscar a alguien en la lista lleva un rato: se puede escribir el nombre

/** Cómo paga lo que falta. Sin el Mercado Pago conectado, en Mis reservas no lo puede pagar. */
const howToPay = (settings) =>
  settings.canCharge === false
    ? 'te lo tiene que pagar en mano: tu Mercado Pago no está conectado.'
    : 'lo puede pagar por Mercado Pago desde Mis reservas.';

/**
 * Qué pasa al cargar un turno que ya pasó. owed: lo que queda debiendo. Uno de otro mes no dice que suma en el Resumen: el
 * que ve es el de este. Y se factura con las fechas de su mes: si ese ya se facturó, en otra factura (lo dice después).
 */
function lateText(date, owed, settings) {
  const thisMonth = date.slice(0, 7) === today().slice(0, 7);
  const month = `${monthName(Number(date.slice(5, 7)) - 1)}${needsYear(date) ? ` de ${date.slice(0, 4)}` : ''}`;
  const text = `Suma en su ficha${thisMonth ? ' y en el Resumen,' : ''} y queda para facturar en ${month}. Le llega un mail.`;
  if (owed <= 0) return text;
  // Sin tope de saldos (null, o sin el dato si los Ajustes son de antes) puede seguir reservando.
  const limit = Number.isFinite(settings.maxBalances) ? ' Hasta que lo pague no puede reservar otro.' : '';
  return `${text} Lo que falta (${money(owed)}) ${howToPay(settings)}${limit}`;
}

/**
 * Reservar un horario libre para un profesional (por ejemplo, alguien que pagó en efectivo). Arranca sin nadie elegido y
 * sin decir cuánto cobró: le sale un mail y queda anotada la plata, así que un toque apurado no puede alcanzar. Mientras se
 * guarda no se cierra: «Cancelar» no frenaba nada, y si fallaba no se enteraba.
 * late: el turno ya empezó o ya pasó y nadie lo había reservado; se anota quién lo usó.
 */
export function AdminBookDialog({ slot, settings, late = false, onClose, onDone }) {
  const formId = useId();
  const tenants = useTenants('aprobado');
  const book = useAdminBook();
  const [tenantId, setTenantId] = useState('');
  const [charge, setCharge] = useState(null);
  const [search, setSearch] = useState('');
  const list = [...(tenants.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const shown = list.filter((u) => matches(u.name, search));
  // Solo vale quien se ve elegido: si al buscar dejó de estar en la lista, no.
  const who = shown.find((u) => u.id === tenantId);
  // El precio es el arreglado con quien reserva o, si no hay, el del box. El servidor cobra lo mismo.
  const q = quote(settings, slot.start, slot.end, {
    pricePerHour: priceForBox(slot.box, settings.pricePerHour, who?.agreedPrice),
  });
  const owed = { sena: q.total - q.deposit, nada: q.total }[charge] ?? 0;
  const lateTitle = `Cargar un turno que ya ${isPast(slot.date, slot.end) ? 'pasó' : 'empezó'}`;
  // Yendo para atrás de a una semana es fácil pasarse: si es de otro año, lo dice.
  const year = slot.date.slice(0, 4);
  const ofYear = late && year !== today().slice(0, 4) ? ` de ${year}` : '';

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
        ...(late && { late }),
        // Lo que está viendo: si ya no es eso (cambió el precio en otra pantalla), no se guarda y se lo dice.
        total: q.total,
        deposit: q.deposit,
      },
      { onSuccess: (result) => onDone(who, result) },
    );
  };

  return (
    <Modal
      open
      title={late ? lateTitle : 'Reservar para un profesional'}
      onClose={onClose}
      busy={book.isPending}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={book.isPending}>
            Cancelar
          </button>
          <button
            type="submit"
            form={formId}
            className="btn btn-primary"
            disabled={!who || !charge || book.isPending}
          >
            {book.isPending && <span className="spinner" aria-hidden="true" />}
            {late ? 'Cargarlo' : 'Reservar'}
          </button>
        </>
      }
    >
      <form id={formId} className="stack" noValidate onSubmit={submit}>
        <p className="muted">
          {slot.box.name} · {fmtDate(slot.date)}
          {ofYear} · {range(slot.start, slot.end)} · <strong>{money(q.total)}</strong>
        </p>
        {tenants.isPending ? (
          <Spinner label="Cargando profesionales…" />
        ) : tenants.isLoadingError ? (
          <ErrorState error={tenants.error} onRetry={tenants.refetch} />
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
                  {shown.length
                    ? `Elegí a quién${search.trim() && ` (${shown.length})`}`
                    : 'Nadie con ese nombre'}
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
        {late ? (
          <p className="small muted" aria-live="polite">
            {lateText(slot.date, owed, settings)}
          </p>
        ) : (
          <p className="small muted">
            Al profesional le llega un mail con la reserva. Lo que falte {howToPay(settings)}
          </p>
        )}
        <FormError>{book.error?.message}</FormError>
      </form>
    </Modal>
  );
}
