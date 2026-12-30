import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, FormError, PageLoader } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { paymentsApi } from '../api/payments.api.js';
import { CheckoutSummary } from '../components/CheckoutSummary.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

const TITLE = { saldo: 'Pagar saldo', maquina: 'Pagar máquina' };

/**
 * Pago de prueba (/pago/simulado?checkout=…): solo existe en desarrollo, cuando la API no tiene
 * credenciales de Mercado Pago. Hace de checkout: aprobar o rechazar, y vuelve a /pago/resultado.
 */
export function SimulatedPaymentPage() {
  useTitle('Pago de prueba');
  const [params] = useSearchParams();
  const id = params.get('checkout');
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ['checkout', id, 'simulado'],
    queryFn: () => paymentsApi.status(id),
    enabled: Boolean(id),
    gcTime: 0,
  });
  const pay = useMutation({
    mutationFn: (approve) => paymentsApi.simulate(id, approve),
    onSuccess: (_data, approve) =>
      navigate(`/pago/resultado?checkout=${id}&status=${approve ? 'approved' : 'rejected'}`, {
        replace: true,
      }),
  });

  if (!id) return <Navigate to="/mis-reservas" replace />;
  if (query.isPending) return <PageLoader />;
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />;

  const { checkout, reservations } = query.data;
  if (checkout.status !== 'abierto') return <Navigate to={`/pago/resultado?checkout=${id}`} replace />;

  return (
    <section className="result-card mp-sim">
      <span className="sim-tag">Pago de prueba · sin Mercado Pago</span>
      <h1>{TITLE[checkout.kind] ?? 'Pagar reserva'}</h1>
      <p className="mp-amount">{money(checkout.amount)}</p>
      <CheckoutSummary checkout={checkout} reservations={reservations} />
      <p className="small muted">
        En producción, acá se abre Mercado Pago. Elegí qué querés que pase para probar el resto del sistema.
      </p>
      <FormError>{pay.error?.message}</FormError>
      <div className="done-actions">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => pay.mutate(false)}
          disabled={pay.isPending}
        >
          Rechazar el pago
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => pay.mutate(true)}
          disabled={pay.isPending}
        >
          {pay.isPending ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
          Aprobar el pago
        </button>
      </div>
    </section>
  );
}
