import { useState } from 'react';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, PageLoader, StatusBadge } from '../../../shared/ui/feedback.jsx';
import { isPast, money } from '../../../shared/utils/format.js';
import { useStats } from '../../stats/index.js';
import { RefundsSection } from '../components/RefundsSection.jsx';
import { ReservationDetailDialog, payLabel, reservationText } from '../../reservations/index.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

function Row({ r, children }) {
  return (
    <article className="list-row">
      <div>
        <strong>{r.tenant?.name}</strong> {isPast(r.date, r.end) && <StatusBadge status="cumplida" />}
        <p className="muted small">{reservationText(r)}</p>
        <p className="small">{payLabel(r)}</p>
      </div>
      <div className="row-actions">{children}</div>
    </article>
  );
}

function Section({ title, count, empty, children }) {
  return (
    <>
      <h2 className="section-title">
        {title} <span className="count">{count}</span>
      </h2>
      {count ? (
        children
      ) : (
        <p className="empty">
          <Icon name="check" size={18} />
          {empty}
        </p>
      )}
    </>
  );
}

/** Pagos: saldos pendientes (también los de turnos que ya pasaron) y devoluciones. Todos los cobros entran por Mercado Pago. */
export function AdminPaymentsPage() {
  useTitle('Pagos');
  const stats = useStats();
  const [detail, setDetail] = useState(null);

  const head = (
    <section className="page-head">
      <div>
        <h1>Pagos</h1>
        <p className="muted">Saldos por cobrar y devoluciones. Los pagos entran por Mercado Pago.</p>
      </div>
    </section>
  );
  if (stats.isPending)
    return (
      <>
        {head}
        <PageLoader />
      </>
    );
  if (stats.error)
    return (
      <>
        {head}
        <ErrorState error={stats.error} onRetry={stats.refetch} />
      </>
    );

  const { balances } = stats.data;
  return (
    <>
      {head}
      <Section title="Saldos pendientes" count={balances.length} empty="No hay saldos pendientes.">
        {balances.map((r) => (
          <Row key={r.id} r={r}>
            <span className="amount">{money(r.balance)}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetail(r.id)}>
              Registrar pago
            </button>
          </Row>
        ))}
      </Section>

      <RefundsSection />

      {detail && <ReservationDetailDialog id={detail} onClose={() => setDetail(null)} />}
    </>
  );
}
