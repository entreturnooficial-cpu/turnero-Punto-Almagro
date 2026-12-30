import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader, SuccessMark } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { paymentsApi } from '../api/payments.api.js';
import { resultFor } from '../utils/result.js';
import { openCheckout } from '../utils/openCheckout.js';
import { CheckoutSummary } from '../components/CheckoutSummary.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Cuánto se espera el aviso de Mercado Pago antes de decir "te avisamos por mail". */
const WAIT_MS = 60_000;
const FAILED = ['rejected', 'cancelled', 'failure', 'null'];

/**
 * Vuelta de Mercado Pago (/pago/resultado?checkout=…). Pregunta el estado del pago a la API
 * (que a su vez consulta a Mercado Pago si el aviso no llegó) hasta que se resuelva.
 */
export function PaymentResultPage() {
  useTitle('Resultado del pago');
  const [params] = useSearchParams();
  const id = params.get('checkout');
  const mpStatus = params.get('status') ?? params.get('collection_status');
  // Pasado el minuto se deja de preguntar y se avisa que llega por mail.
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setExpired(true), WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [retry, setRetry] = useState({ busy: false, error: null });

  const query = useQuery({
    queryKey: ['checkout', id],
    queryFn: () => paymentsApi.status(id, { sync: true }),
    enabled: Boolean(id),
    refetchInterval: (q) => {
      const c = q.state.data?.checkout;
      if (!c || c.status !== 'abierto' || FAILED.includes(mpStatus) || c.lastPaymentStatus === 'rejected')
        return false;
      return expired ? false : 3000;
    },
  });

  const status = query.data?.checkout.status;
  useEffect(() => {
    if (status && status !== 'abierto') {
      qc.invalidateQueries({ queryKey: ['reservations'] });
      qc.invalidateQueries({ queryKey: ['agenda'] });
    }
  }, [status, qc]);

  if (!id) {
    return (
      <ResultLayout kind="warn" title="No encontramos ese pago">
        <p>El link está incompleto. Revisá tus reservas para ver en qué quedó.</p>
      </ResultLayout>
    );
  }
  if (query.isPending) return <PageLoader />;
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />;

  const { checkout, reservations } = query.data;
  const result = resultFor(checkout);
  const summary = <CheckoutSummary checkout={checkout} reservations={reservations} />;

  if (checkout.status === 'aprobado') {
    return (
      <ResultLayout kind="ok" title={result.title(reservations.length)}>
        <p>{result.text}</p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'sin_turno') {
    return (
      <ResultLayout kind="warn" title="El pago llegó tarde">
        <p>
          Recibimos tu pago de {money(checkout.amount)}, pero llegó después de que venciera el tiempo para
          pagar y el turno ya lo reservó otra persona. Te vamos a devolver el total.
        </p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'saldo_de_mas') {
    return (
      <ResultLayout kind="warn" title="Te devolvemos este pago">
        <p>
          Recibimos tu pago de {money(checkout.amount)}, pero ya no hacía falta:{' '}
          {reservations[0]?.status === 'confirmada'
            ? 'el saldo de ese turno ya estaba pagado'
            : 'esa reserva ya estaba cancelada'}
          . Te lo devolvemos entero por Mercado Pago; puede tardar unos días en verse.
        </p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'sin_maquina') {
    return (
      <ResultLayout kind="warn" title="Te devolvemos este pago">
        <p>
          Recibimos tu pago de {money(checkout.amount)}, pero llegó cuando la máquina ya no se podía sumar a
          tu turno. Te lo devolvemos entero por Mercado Pago; puede tardar unos días en verse.
        </p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'monto_incorrecto') {
    return (
      <ResultLayout kind="warn" title="Hubo un problema con el pago">
        <p>El monto que llegó no coincide con el de la reserva. La administración lo revisa y te contacta.</p>
        {summary}
      </ResultLayout>
    );
  }

  // Sigue abierto: rechazado, abandonado o esperando el aviso de Mercado Pago.
  const failed = FAILED.includes(mpStatus) || checkout.lastPaymentStatus === 'rejected';
  const waitingLong = !failed && expired;
  const canPay = reservations.length > 0 && reservations.every(result.pending);

  const payAgain = async () => {
    setRetry({ busy: true, error: null });
    try {
      openCheckout(await result.again(checkout, reservations[0]), navigate);
    } catch (err) {
      setRetry({ busy: false, error: err.message });
    }
  };

  if (failed) {
    return (
      <ResultLayout
        kind="warn"
        title="El pago no se completó"
        actions={
          canPay && (
            <button type="button" className="btn btn-primary" onClick={payAgain} disabled={retry.busy}>
              {retry.busy && <span className="spinner" aria-hidden="true" />}
              Probar de nuevo
            </button>
          )
        }
      >
        <p>{canPay ? result.failed : result.closed}</p>
        <FormError>{retry.error}</FormError>
        {summary}
      </ResultLayout>
    );
  }

  return (
    <ResultLayout
      kind={waitingLong ? 'warn' : 'loading'}
      title={waitingLong ? 'Tu pago se está procesando' : 'Confirmando tu pago…'}
    >
      <p>
        {waitingLong
          ? 'Mercado Pago todavía no nos confirmó el pago. Apenas se acredite, te avisamos por mail y lo vas a ver en Mis reservas.'
          : 'Estamos esperando la confirmación de Mercado Pago. Es cuestión de segundos.'}
      </p>
      {summary}
    </ResultLayout>
  );
}

function ResultLayout({ kind, title, children, actions }) {
  return (
    <section className="result-card" aria-live="polite">
      {kind === 'loading' ? (
        <span className="spinner big-spinner" role="status" aria-label="Cargando" />
      ) : (
        <SuccessMark kind={kind} />
      )}
      <h1>{title}</h1>
      {children}
      <div className="done-actions">
        {actions}
        <Link className={`btn ${actions ? 'btn-ghost' : 'btn-primary'}`} to="/mis-reservas">
          Ver mis reservas
        </Link>
        <Link className="btn btn-ghost" to="/agenda">
          Ir a la agenda
        </Link>
      </div>
    </section>
  );
}
