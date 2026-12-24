import { useState } from 'react';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { ErrorState, Spinner, StatusBadge } from '../../../shared/ui/feedback.jsx';
import { fmtDateShort, fmtStamp, money, shortRange } from '../../../shared/utils/format.js';
import { formatCuit, IVA_OPTIONS } from '../../auth/index.js';
import { TenantProfileDialog } from './TenantProfileDialog.jsx';
import { statusKey } from '../../reservations/index.js';
import { useSettings } from '../../settings/index.js';
import { useTenantSummary } from '../hooks/useTenants.js';

const accountStatus = (s) => (s === 'pendiente' ? 'pendiente_cuenta' : s);

/** Ficha de un inquilino: contacto, lo que abonó, horas usadas, cancelaciones y próximos turnos. */
export function TenantCard({ user, onClose, onOpenReservation }) {
  const summary = useTenantSummary(user.id);
  const [editing, setEditing] = useState(false);
  const sm = summary.data;
  const byCategory = useSettings().data?.priceByCategory;
  return (
    <Modal
      open
      title={user.name}
      onClose={onClose}
      autoFocus={false}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>
            Cambiar datos
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Listo
          </button>
        </>
      }
    >
      <div className="account">
        <span className="avatar big" aria-hidden="true">
          {user.name.charAt(0)}
        </span>
        <div>
          {user.profession && <strong>{user.profession}</strong>}
          <p className="muted small">
            <a href={`mailto:${user.email}`}>{user.email}</a>
            {user.phone && ` · ${user.phone}`}
          </p>
          <StatusBadge status={accountStatus(user.status)} />
        </div>
      </div>
      {summary.isPending && <Spinner label="Cargando la ficha…" />}
      {summary.error && <ErrorState error={summary.error} onRetry={summary.refetch} />}
      {sm && (
        <>
          <div className="mini-kpis">
            <div>
              <small>Abonado en total</small>
              <strong>{money(sm.paid)}</strong>
            </div>
            <div>
              <small>Horas usadas</small>
              <strong>{sm.hours} h</strong>
            </div>
            <div>
              <small>Cancelaciones</small>
              <strong>{sm.cancelled}</strong>
            </div>
            <div>
              <small>Debe</small>
              <strong>{money(sm.debt ?? 0)}</strong>
            </div>
          </div>
          <dl className="details tenant-facts">
            {byCategory && (
              <>
                <dt>Categoría</dt>
                <dd>
                  {sm.category
                    ? `${sm.category.name} · ${money(sm.category.pricePerHour)} la hora`
                    : 'Sin categoría (precio general)'}
                </dd>
              </>
            )}
            <dt>CUIT</dt>
            <dd>{user.cuit ? formatCuit(user.cuit) : 'Sin cargar'}</dd>
            <dt>IVA</dt>
            <dd>{IVA_OPTIONS.find(([v]) => v === user.ivaCondition)?.[1] ?? 'Sin cargar'}</dd>
            <dt>Domicilio fiscal</dt>
            <dd>{user.address?.trim() || 'Sin cargar'}</dd>
            <dt>Datos personales</dt>
            <dd>
              {sm.consent
                ? `Aceptó el aviso (versión ${sm.consent.version}) el ${fmtStamp(sm.consent.createdAt)}`
                : 'Todavía no aceptó el aviso'}
            </dd>
          </dl>
          <h3 className="sub">Próximos turnos</h3>
          {sm.upcoming.length ? (
            <ul className="next-list">
              {sm.upcoming.map((r) => (
                <li key={r.id}>
                  <button type="button" className="link-btn plain" onClick={() => onOpenReservation(r.id)}>
                    {fmtDateShort(r.date)} · {shortRange(r.start, r.end)}
                  </button>
                  <span>
                    {r.box?.name} <StatusBadge status={statusKey(r)} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No tiene turnos próximos.</p>
          )}
        </>
      )}
      {editing && (
        <TenantProfileDialog
          user={user}
          category={summary.data?.category}
          onClose={() => setEditing(false)}
        />
      )}
    </Modal>
  );
}
