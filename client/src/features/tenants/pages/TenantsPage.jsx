import { useState } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, PageLoader, StatusBadge } from '../../../shared/ui/feedback.jsx';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useNow } from '../../../shared/hooks/useNow.js';
import { isPast, money, today } from '../../../shared/utils/format.js';
import { ReservationDetailDialog, isActive, useBookings } from '../../reservations/index.js';
import { useSetUserStatus, useTenants } from '../hooks/useTenants.js';
import { AgreedPrice } from '../components/AgreedPrice.jsx';
import { TenantCard } from '../components/TenantCard.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import '../styles/tenants.css';

const DONE = {
  aprobado: 'Se aprobó',
  rechazado: 'Se rechazó',
  suspendido: 'Se suspendió',
};
const ASK = {
  rechazado: {
    title: '¿Rechazar la solicitud de',
    text: 'Le llega un mail que dice que no fue aprobada. Si cambiás de idea, podés habilitar la cuenta desde la lista.',
    ok: 'Sí, rechazar',
  },
  suspendido: {
    title: '¿Suspender a',
    text: 'No va a poder reservar hasta que vuelvas a habilitar su cuenta. Le llega un mail para avisarle.',
    ok: 'Sí, suspender',
  },
};
const accountStatus = (s) => (s === 'pendiente' ? 'pendiente_cuenta' : s);

/** Profesionales: aprobar las solicitudes nuevas y gestionar las cuentas. */
export function TenantsPage() {
  useTitle('Profesionales');
  const tenants = useTenants();
  const upcoming = useBookings({ from: today() });
  const setStatus = useSetUserStatus();
  const toast = useToast();
  const now = useNow();
  const [cardId, setCardId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [asking, setAsking] = useState(null); // { user, status }: rechazar y suspender se confirman, porque sale un mail

  const change = (u, status) =>
    setStatus.mutate(
      { id: u.id, status },
      {
        onSuccess: () => {
          setAsking(null);
          toast(`${DONE[status]} la cuenta de ${u.name}. Se le avisó por mail.`);
        },
        onError: (err) => toast(err.message, { kind: 'error' }),
      },
    );

  const active = (u) =>
    (upcoming.data ?? []).filter(
      (r) => (r.tenant?.id ?? r.tenant) === u.id && isActive(r, now) && !isPast(r.date, r.end),
    ).length;
  const all = tenants.data ?? [];
  // La ficha sale de la lista, para que muestre los datos al día si cambian con la ficha abierta.
  const card = cardId ? all.find((u) => u.id === cardId) : null;
  const pending = all.filter((u) => u.status === 'pendiente');
  const others = all.filter((u) => u.status !== 'pendiente');

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Profesionales</h1>
          <p className="muted">Aprobá a quienes ya entrevistaste. Solo los aprobados pueden reservar.</p>
        </div>
      </section>
      {tenants.isPending && <PageLoader />}
      {tenants.error && <ErrorState error={tenants.error} onRetry={tenants.refetch} />}
      {tenants.data && (
        <>
          <h2 className="section-title">
            Solicitudes nuevas <span className="count">{pending.length}</span>
          </h2>
          {pending.length ? (
            pending.map((u) => (
              <article key={u.id} className="list-row">
                <div>
                  <strong>{u.name}</strong>
                  <p className="muted small">
                    {[u.profession, u.email, u.phone].filter(Boolean).join(' · ')}
                  </p>
                  {u.emailVerified === false && (
                    <p className="small warn-text">
                      Todavía no confirmó su mail: hasta que lo haga no va a poder entrar, aunque la apruebes.
                    </p>
                  )}
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setAsking({ user: u, status: 'rechazado' })}
                    disabled={setStatus.isPending}
                  >
                    Rechazar
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => change(u, 'aprobado')}
                    disabled={setStatus.isPending}
                  >
                    Aprobar
                  </button>
                </div>
              </article>
            ))
          ) : (
            <p className="empty">
              <Icon name="check" size={18} />
              No hay solicitudes nuevas.
            </p>
          )}

          <h2 className="section-title">Todos</h2>
          {others.length ? (
            <div className="table-wrap">
              <table className="tenants-table">
                <thead>
                  <tr>
                    <th>Profesional</th>
                    <th>Contacto</th>
                    <th>Precio arreglado</th>
                    <th>Reservas activas</th>
                    <th>Debe</th>
                    <th>Estado</th>
                    <th>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {others.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <button type="button" className="link-btn plain" onClick={() => setCardId(u.id)}>
                          {u.name}
                        </button>
                        {u.profession && (
                          <>
                            <br />
                            <span className="muted small">{u.profession}</span>
                          </>
                        )}
                      </td>
                      <td className="small tenant-contact">
                        {u.email}
                        {u.phone && (
                          <>
                            <br />
                            {u.phone}
                          </>
                        )}
                      </td>
                      <td className="small" data-label="Precio arreglado">
                        <AgreedPrice user={u} />
                      </td>
                      <td data-label="Reservas">{upcoming.data ? active(u) : '…'}</td>
                      <td data-label="Debe">
                        {u.debt > 0 ? (
                          <span className={u.overdueDebt > 0 ? 'warn-text' : ''}>
                            {money(u.debt)}
                            {u.overdueDebt > 0 && (
                              <span className="sr-only"> (de turnos que ya pasaron)</span>
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="tenant-status">
                        <StatusBadge status={accountStatus(u.status)} />
                      </td>
                      <td className="right">
                        {u.status === 'aprobado' ? (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => setAsking({ user: u, status: 'suspendido' })}
                            disabled={setStatus.isPending}
                          >
                            Suspender
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => change(u, 'aprobado')}
                            disabled={setStatus.isPending}
                          >
                            Habilitar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">Todavía no hay profesionales aprobados.</p>
          )}
        </>
      )}
      {card && (
        <TenantCard
          user={card}
          onClose={() => setCardId(null)}
          onOpenReservation={(id) => {
            setCardId(null);
            setDetail(id);
          }}
        />
      )}
      {detail && <ReservationDetailDialog id={detail} onClose={() => setDetail(null)} />}
      {asking && (
        <ConfirmDialog
          open
          danger
          title={`${ASK[asking.status].title} ${asking.user.name}?`}
          okLabel={ASK[asking.status].ok}
          busy={setStatus.isPending}
          onOk={() => change(asking.user, asking.status)}
          onClose={() => setAsking(null)}
        >
          <p>{ASK[asking.status].text}</p>
          {asking.status === 'suspendido' && active(asking.user) > 0 && (
            <p className="muted small tenant-ahead">
              {active(asking.user) === 1
                ? 'Tiene una reserva por delante, que sigue en pie. Si no va a venir, cancelala desde la agenda.'
                : `Tiene ${active(asking.user)} reservas por delante, que siguen en pie. Si no va a venir, cancelalas desde la agenda.`}
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
