import { useState } from 'react';
import { ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useStats } from '../../stats/index.js';
import { BalancesSection } from '../components/BalancesSection.jsx';
import { LedgerSection } from '../components/LedgerSection.jsx';
import { RefundsSection } from '../components/RefundsSection.jsx';
import { ReservationDetailDialog } from '../../reservations/index.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/**
 * Pagos: saldos pendientes (también los de turnos que ya pasaron), devoluciones, y lo que entró y se devolvió cada mes. Lo
 * que se paga al reservar entra por Mercado Pago; un saldo, también en efectivo.
 */
export function AdminPaymentsPage() {
  useTitle('Pagos');
  const stats = useStats();
  const [detail, setDetail] = useState(null);

  const head = (
    <section className="page-head">
      <div>
        <h1>Pagos</h1>
        <p className="muted">
          Saldos por cobrar, devoluciones y lo que entró mes por mes. Las reservas se pagan por Mercado Pago.
        </p>
      </div>
    </section>
  );
  const problem = stats.error && <ErrorState error={stats.error} onRetry={stats.refetch} />;
  if (!stats.data)
    return (
      <>
        {head}
        {problem || <PageLoader />}
      </>
    );

  // Con la lista ya cargada, que falle el pedido de cada minuto no la saca: se perdía lo que había marcado.
  return (
    <>
      {head}
      {problem}
      <BalancesSection balances={stats.data.balances} onOpen={setDetail} />
      <RefundsSection />
      <LedgerSection onOpen={setDetail} />
      {detail && <ReservationDetailDialog id={detail} onClose={() => setDetail(null)} />}
    </>
  );
}
