import { useEffect, useRef } from 'react';
import { HowToAsk } from '../contact/WhatsAppLink.jsx';
import { Icon } from './Icon.jsx';

/* Estados y etiquetas compartidas: carga, vacío, error, check animado y badges de estado. */

export const Spinner = ({ label = 'Cargando…' }) => (
  <span className="spinner" role="status" aria-label={label} />
);

export function PageLoader() {
  return (
    <div className="page-loader">
      <Spinner />
    </div>
  );
}

export function EmptyState({ icon = 'info', children, action, small = false }) {
  return (
    <div className={`empty-state${small ? ' small' : ''}`}>
      <Icon name={icon} size={28} />
      <p>{children}</p>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="empty-state" role="alert">
      <Icon name="alert" size={28} />
      <p>
        {error?.message ?? 'No pudimos cargar esta información.'}
        <HowToAsk text={error?.message} />
      </p>
      {onRetry && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
          <Icon name="refresh" size={16} />
          Reintentar
        </button>
      )}
    </div>
  );
}

/** Check animado (ok) o signo de atención (warn) para pantallas de confirmación. */
export function SuccessMark({ kind = 'ok' }) {
  return (
    <div className={`success ${kind}`}>
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle cx="26" cy="26" r="24" />
        {kind === 'warn' ? <path d="M26 14v14M26 36v1" /> : <path d="m15 27 7.5 7.5L38 19" />}
      </svg>
    </div>
  );
}

const STATUS = {
  // reservas
  pendiente_pago: ['Esperando el pago', 'warn'],
  confirmada: ['Confirmada', 'ok'],
  cumplida: ['Cumplida', 'muted'],
  cancelada: ['Cancelada', 'muted'],
  vencida: ['Venció el plazo de pago', 'muted'],
  // cuentas
  aprobado: ['Aprobado', 'ok'],
  pendiente_cuenta: ['Pendiente', 'warn'],
  suspendido: ['Suspendido', 'danger'],
  rechazado: ['Rechazado', 'muted'],
};

/** Etiqueta de estado. Para cuentas pendientes usar status="pendiente_cuenta". */
export function StatusBadge({ status, label }) {
  const [text, tone] = STATUS[status] ?? [label ?? status, 'muted'];
  return <span className={`badge ${tone}`}>{label ?? text}</span>;
}

/** Mensaje de error de un formulario o acción (se lee en voz alta al aparecer). */
export function FormError({ children }) {
  const ref = useRef(null);
  // En un celular, en una ventana larga, quedaba abajo de lo que se ve: parecía que el botón no hacía nada.
  useEffect(() => {
    if (children) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [children]);
  if (!children) return null;
  return (
    <p className="form-error" role="alert" ref={ref}>
      {children}
      <HowToAsk text={children} />
    </p>
  );
}
