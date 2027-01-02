import { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.jsx';
import { ToastContext } from './useToast.js';

/**
 * Avisos cortos abajo de la pantalla. toast(mensaje, { kind: 'ok' | 'error', undo, long }) — con undo
 * aparece el botón "Deshacer" y el aviso dura más. long: dice algo que hay que alcanzar a leer; dura como los errores.
 * Al tocar uno se va, salvo el que trae «Deshacer».
 */
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const seq = useRef(0);

  const dismiss = useCallback((id) => {
    setItems((list) => list.map((t) => (t.id === id ? { ...t, out: true } : t)));
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), 400);
  }, []);

  const toast = useCallback(
    (message, { kind = 'ok', undo, long = kind === 'error' } = {}) => {
      const id = ++seq.current;
      setItems((list) => [...list.slice(-1), { id, message, kind, undo }]); // como mucho dos a la vez
      // Los errores suelen ser más largos y hay que alcanzar a leerlos: uno de varios renglones, más todavía.
      const toRead = Math.max(8000, String(message).length * 60);
      setTimeout(() => dismiss(id), undo ? 6000 : long ? toRead : 3000);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);
  const host = typeof document !== 'undefined' ? (document.getElementById('shell') ?? document.body) : null;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {host &&
        createPortal(
          <div id="toasts" role="status" aria-live="polite">
            {items.map((t) => (
              <div
                key={t.id}
                className={`toast ${t.kind}${t.out ? ' out' : ''}`}
                onClick={t.undo ? undefined : () => dismiss(t.id)}
              >
                {t.kind === 'ok' && <Icon name="check" size={18} />}
                {t.kind === 'info' && <Icon name="info" size={18} />}
                <span>{t.message}</span>
                {t.undo && (
                  <button
                    type="button"
                    className="toast-undo"
                    onClick={() => {
                      dismiss(t.id);
                      t.undo();
                    }}
                  >
                    Deshacer
                  </button>
                )}
              </div>
            ))}
          </div>,
          host,
        )}
    </ToastContext.Provider>
  );
}
