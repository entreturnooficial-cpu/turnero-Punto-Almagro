import { createContext, useContext } from 'react';

export const ToastContext = createContext(null);

/** toast(mensaje, { kind: 'ok' | 'error', undo, long }) — ver ToastProvider. */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast tiene que usarse dentro de <ToastProvider>');
  return ctx.toast;
}
