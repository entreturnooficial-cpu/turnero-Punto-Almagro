import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker, useLocation, useNavigate } from 'react-router';
import { Icon } from './Icon.jsx';

/** Modales abiertos, del más viejo al más nuevo: solo el de arriba atiende Escape y Tab. */
const stack = [];

/** Quien hace doble clic para abrirla, con el segundo toca el fondo: recién después de este rato, cierra. */
const DOUBLE = 500;

/** Cuánto se espera a que termine de guardar antes de dejar cerrarla igual. */
const LIMIT = 20_000;

/** Con dos toques seguidos en lo que la cierra, el segundo cae en lo de atrás: cuánto después y a cuántos píxeles. */
const AGAIN = { ms: 400, px: 30 };

/** Un momento, ese mismo lugar (tap) no hace nada: abría otra ventana o entraba a un consultorio. El teclado y lo demás, sí. */
function ignoreSecondTap(tap) {
  const ignore = (e) => {
    if (!e.isTrusted || !e.detail) return; // con Enter, detail es 0
    if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > AGAIN.px) return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('click', ignore, true);
  setTimeout(() => document.removeEventListener('click', ignore, true), AGAIN.ms);
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Con la ventana abierta, el «atrás» del celular la cierra (o vuelve un paso): no se va de la página. */
function BackCloses({ onBack }) {
  const blocker = useBlocker(({ historyAction }) => historyAction === 'POP');
  const backRef = useRef(onBack);
  useEffect(() => {
    backRef.current = onBack;
  });
  // Recién abierta la página no hay otra nuestra antes: «atrás» se iba sin pasar por el freno. Con una entrada igual, no.
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    const { history, location } = window; // la dirección de verdad: la del enrutador puede venir un paso atrás (?turno=)
    if (history.state?.idx === 0 && location.pathname === pathname)
      navigate(pathname + location.search + location.hash, { state: history.state.usr });
  }, [navigate, pathname]);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    blocker.reset();
    backRef.current?.();
  }, [blocker]);
  return null;
}

/**
 * Mientras se guarda no se cierra: cerrarla no frenaba nada, y si fallaba no se enteraba. Pero si se quedó sin señal en el
 * medio la respuesta puede no llegar nunca: pasado el límite, sí.
 */
function useLocked(busy) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setTimeout(() => setLate(true), LIMIT);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [busy]);
  return busy && !late;
}

/**
 * Ventana modal (en el celular se abre como hoja desde abajo). Cierra con Escape o tocando afuera,
 * y mantiene el foco adentro mientras está abierta. onBack: qué hace «atrás», si no es cerrarla (false: nada; la
 * pregunta por lo que no se guardó ya frena la salida, y dos frenos juntos no dejaban salir). busy: está guardando, no se
 * cierra de ninguna manera. Los botones del pie no toman toques apenas aparecen (base.css): si cambian con la ventana
 * abierta, el pie lleva una key, así vuelve a empezar.
 */
export function Modal({
  open,
  title,
  onClose: close,
  onBack: back = close,
  busy = false,
  children,
  footer,
  wide = false,
  className = '',
  autoFocus = true,
  stacked = false,
}) {
  const locked = useLocked(busy);
  const onClose = locked ? undefined : close;
  const onBack = locked ? () => {} : back;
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
        // Con todo apagado (mientras se guarda) tampoco se sale a la página de atrás.
        if (!items.length) {
          e.preventDefault();
          modal.focus();
          return;
        }
        const first = items[0];
        const last = items.at(-1);
        const at = document.activeElement;
        // Recién abierta el foco puede estar en la ventana misma, o afuera si el botón que se tocó ya no está.
        const out = !modal.contains(at);
        if (e.shiftKey && (at === first || at === modal || out)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (at === last || out)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    let tap = null;
    const onTap = (e) => {
      tap = { x: e.clientX, y: e.clientY };
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onTap, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onTap, true);
      stack.splice(stack.indexOf(token), 1);
      if (!stack.length) {
        document.body.classList.remove('no-scroll');
        if (tap) ignoreSecondTap(tap);
      }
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
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={!onClose}
            aria-label="Cerrar"
          >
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

/**
 * Confirmación simple: "¿Seguro?" con Volver y la acción. okDisabled frena solo la acción. No arranca parada en la acción:
 * con Enter dos veces seguidas se confirmaba sin llegar a leer. Mientras se hace (busy) no se cierra.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  okLabel,
  cancelLabel = 'Volver',
  onOk,
  onClose,
  onBack,
  autoFocus = false,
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
      busy={busy}
      autoFocus={autoFocus}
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
