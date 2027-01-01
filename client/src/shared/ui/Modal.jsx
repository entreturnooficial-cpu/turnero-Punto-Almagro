import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker } from 'react-router';
import { Icon } from './Icon.jsx';

/** Modales abiertos, del más viejo al más nuevo: solo el de arriba atiende Escape y Tab. */
const stack = [];

/** Quien hace doble clic para abrirla, con el segundo toca el fondo: recién después de este rato, cierra. */
const DOUBLE = 500;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Con la ventana abierta, el «atrás» del celular la cierra (o vuelve un paso): no se va de la página. */
function BackCloses({ onBack }) {
  const blocker = useBlocker(({ historyAction }) => historyAction === 'POP');
  const backRef = useRef(onBack);
  useEffect(() => {
    backRef.current = onBack;
  });
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    blocker.reset();
    backRef.current?.();
  }, [blocker]);
  return null;
}

/**
 * Ventana modal (en el celular se abre como hoja desde abajo). Cierra con Escape o tocando afuera,
 * y mantiene el foco adentro mientras está abierta. onBack: qué hace «atrás», si no es cerrarla (false: nada; la
 * pregunta por lo que no se guardó ya frena la salida, y dos frenos juntos no dejaban salir).
 */
export function Modal({
  open,
  title,
  onClose,
  onBack = onClose,
  children,
  footer,
  wide = false,
  className = '',
  autoFocus = true,
  stacked = false,
}) {
  const ref = useRef(null);
  const openedAt = useRef(0);
  const titleId = useId();
  // onClose suele ser una función nueva en cada render: se guarda aparte para no reiniciar el efecto
  // (eso movería el foco mientras se escribe).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return undefined;
    const token = {};
    stack.push(token);
    openedAt.current = performance.now();
    const previous = document.activeElement;
    document.body.classList.add('no-scroll');
    const modal = ref.current;
    // Con autoFocus va al primer campo o al botón principal; si no, al diálogo (igual queda adentro).
    const first = autoFocus
      ? modal?.querySelector('input:not([type=hidden]):not([type=file]), select, textarea, .btn-primary')
      : null;
    (first ?? modal)?.focus();
    const onKey = (e) => {
      if (stack.at(-1) !== token) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current?.();
      }
      if (e.key === 'Tab' && modal) {
        const items = [...modal.querySelectorAll(FOCUSABLE)];
        if (!items.length) return;
        const first = items[0];
        const last = items.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(token), 1);
      if (!stack.length) document.body.classList.remove('no-scroll');
      previous?.focus?.();
    };
  }, [open, autoFocus]);

  if (!open) return null;
  return createPortal(
    <div
      className={`modal-backdrop${stacked ? ' stacked' : ''}`}
      onMouseDown={(e) =>
        e.target === e.currentTarget && performance.now() - openedAt.current > DOUBLE && onClose?.()
      }
    >
      {onBack && <BackCloses onBack={onBack} />}
      <div
        ref={ref}
        className={`modal${wide ? ' wide' : ''} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.getElementById('shell') ?? document.body,
  );
}

/** Confirmación simple: "¿Seguro?" con Volver y la acción. okDisabled frena solo la acción. */
export function ConfirmDialog({
  open,
  title,
  children,
  okLabel,
  cancelLabel = 'Volver',
  onOk,
  onClose,
  onBack,
  danger = false,
  busy = false,
  okDisabled = false,
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      onBack={onBack}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onOk}
            disabled={busy || okDisabled}
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            {okLabel}
          </button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
