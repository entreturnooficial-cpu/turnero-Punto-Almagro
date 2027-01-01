import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader, SuccessMark } from '../../../shared/ui/feedback.jsx';
import { money } from '../../../shared/utils/format.js';
import { paymentsApi } from '../api/payments.api.js';
import { expiredText, holdText, progressOf, resultFor } from '../utils/result.js';
import { openCheckout } from '../utils/openCheckout.js';
import { CheckoutSummary } from '../components/CheckoutSummary.jsx';
import { useNow } from '../../../shared/hooks/useNow.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Cuánto se espera el aviso de Mercado Pago antes de decir "te avisamos por mail". */
const WAIT_MS = 60_000;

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
  const now = useNow(); // el plazo para pagar se puede vencer mirando esta pantalla
  const [retry, setRetry] = useState({ busy: false, error: null });

  const query = useQuery({
    queryKey: ['checkout', id],
    queryFn: () => paymentsApi.status(id, { sync: true }),
    enabled: Boolean(id),
    gcTime: 0, // si vuelve con «atrás», se pregunta de nuevo: en el medio la pudo pagar con otro link
    refetchInterval: ({ state }) =>
      !expired && state.data && progressOf(state.data, mpStatus).waiting ? 3000 : false,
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
  // Si una de las preguntas falla, se sigue mostrando lo último que se supo.
  if (query.error && !query.data) return <ErrorState error={query.error} onRetry={query.refetch} />;

  const { checkout, reservations } = query.data;
  const result = resultFor(checkout);
  const summary = <CheckoutSummary checkout={checkout} reservations={reservations} />;
  const { over, failed, payable: left, waiting } = progressOf(query.data, mpStatus, now);
  const payable = retry.error?.code === 'HOLD_EXPIRED' ? null : left; // el plazo lo dice el servidor

  if (over) {
    return (
      <ResultLayout kind={over.kind} title={over.title}>
        <p>{over.text}</p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'aprobado' && !waiting) {
    return (
      <ResultLayout
        kind="ok"
        title={result.title(reservations.filter((r) => r.status !== 'cancelada').length)}
      >
        <p>{result.text}</p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'sin_maquina') {
    return (
      <ResultLayout kind="warn" title="Te devolvemos este pago">
        <p>
          Recibimos tu pago de {money(checkout.amount)}, pero llegó cuando el equipo ya no se podía sumar a tu
          turno. Te lo devolvemos entero por Mercado Pago; puede tardar unos días en verse.
        </p>
        {summary}
      </ResultLayout>
    );
  }
  if (checkout.status === 'monto_incorrecto') {
    return (
      <ResultLayout kind="warn" title="Hubo un problema con el pago">
        <p>
          El monto que llegó no coincide con el que había que pagar. Te lo devolvemos entero por Mercado Pago;
          puede tardar unos días en verse.
        </p>
        {summary}
      </ResultLayout>
    );
  }

  // Sigue abierto: rechazado, abandonado o esperando el aviso de Mercado Pago (o se cobró y falta que pase a la reserva).
  const payAgain = async () => {
    setRetry({ busy: true, error: null });
    try {
      openCheckout(await result.again(checkout, payable[0]), navigate);
    } catch (err) {
      setRetry({ busy: false, error: err });
      query.refetch(); // si fue porque ya está paga o se canceló, que se vea
    }
  };

  if (failed) {
    return (
      <ResultLayout
        kind="warn"
        title="El pago no se completó"
        actions={
          payable && (
            <button type="button" className="btn btn-primary" onClick={payAgain} disabled={retry.busy}>
              {retry.busy && <span className="spinner" aria-hidden="true" />}
              Probar de nuevo
            </button>
          )
        }
      >
        <p>{payable ? result.failed(payable) : expiredText(reservations)}</p>
        <FormError>{payable && retry.error?.message}</FormError>
        {summary}
      </ResultLayout>
    );
  }

  const charged = checkout.status === 'aprobado';
  const later = 'Apenas se acredite, te avisamos por mail y lo vas a ver en Mis reservas.';
  const hold = expired && !charged && holdText(reservations, now);
  return (
    <ResultLayout
      kind={expired ? 'warn' : 'loading'}
      title={expired ? 'Tu pago se está procesando' : 'Confirmando tu pago…'}
    >
      <p>
        {charged
          ? `Mercado Pago ya aprobó el pago y lo estamos anotando. ${expired ? later : 'Es cuestión de segundos.'}`
          : expired
            ? `Mercado Pago todavía no nos confirmó el pago. ${later}`
            : 'Estamos esperando la confirmación de Mercado Pago. Es cuestión de segundos.'}
      </p>
      {hold && <p>{hold}</p>}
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
