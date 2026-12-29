import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader, SuccessMark } from '../../../shared/ui/feedback.jsx';
import { isPast, money } from '../../../shared/utils/format.js';
import { reservationsApi } from '../../reservations/index.js';
import { paymentsApi } from '../api/payments.api.js';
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
  const isBalance = checkout.kind === 'saldo';
  const isMachine = checkout.kind === 'maquina';
  const summary = <CheckoutSummary checkout={checkout} reservations={reservations} />;

  if (checkout.status === 'aprobado') {
    const n = reservations.length;
    return (
      <ResultLayout
        kind="ok"
        title={
          isMachine
            ? '¡Máquina alquilada!'
            : isBalance
              ? '¡Saldo pagado!'
              : n > 1
                ? `¡${n} turnos reservados!`
                : '¡Turno reservado!'
        }
      >
        <p>{isBalance ? 'Ya está todo abonado.' : 'Te mandamos la confirmación por mail.'}</p>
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
  if (checkout.status === 'sin_maquina') {
    return (
      <ResultLayout kind="warn" title="Te devolvemos este pago">
        <p>
          Recibimos tu pago de {money(checkout.amount)}, pero llegó cuando la máquina ya no se podía sumar a
          tu turno. Te lo devolvemos entero por Mercado Pago; puede tardar unos días en verse. Tu turno sigue
          igual.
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
  // El saldo se puede pagar también después del turno; una reserva sin pagar, solo mientras está por venir, y una
  // máquina, hasta la hora en que se iba a usar.
  const stillHeld = reservations.every((r) =>
    isMachine
      ? r.status === 'confirmada' && !isPast(r.date, checkout.rental.start)
      : isBalance
        ? r.status === 'confirmada' && r.balance > 0
        : r.status === 'pendiente_pago' && r.upcoming,
  );

  const payAgain = async () => {
    setRetry({ busy: true, error: null });
    try {
      const { id } = reservations[0];
      const { rental } = checkout;
      const c = isMachine
        ? await reservationsApi.rentMachine({
            id,
            machineId: rental.machine,
            start: rental.start,
            end: rental.end,
          })
        : isBalance
          ? await paymentsApi.balance(id)
          : await paymentsApi.checkoutForBooking(id);
      openCheckout(c, navigate);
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
          stillHeld && (
            <button type="button" className="btn btn-primary" onClick={payAgain} disabled={retry.busy}>
              {retry.busy && <span className="spinner" aria-hidden="true" />}
              Probar de nuevo
            </button>
          )
        }
      >
        <p>
          {isMachine
            ? `Mercado Pago no aprobó el pago y la máquina no quedó alquilada. Tu turno sigue igual.${
                stillHeld ? ' Podés intentarlo de nuevo con otro medio.' : ''
              }`
            : stillHeld
              ? isBalance
                ? 'Mercado Pago no aprobó el pago del saldo. Podés intentarlo de nuevo.'
                : 'Mercado Pago no aprobó el pago. El turno sigue guardado unos minutos: podés intentarlo de nuevo con otro medio.'
              : isBalance
                ? 'Mercado Pago no aprobó el pago, pero ese saldo ya no está pendiente: no tenés que pagarlo.'
                : 'Mercado Pago no aprobó el pago y el turno ya se liberó. Podés elegir otro horario en la agenda.'}
        </p>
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
