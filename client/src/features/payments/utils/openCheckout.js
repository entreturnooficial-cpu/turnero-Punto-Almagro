import { leavePage } from '../../../shared/utils/leavePage.js';

/**
 * Lleva a pagar. Con Mercado Pago real sale de la app hacia el checkout; en modo simulado
 * (desarrollo sin credenciales) la API devuelve un link a /pago/simulado y se navega adentro,
 * sin recargar. back: dónde queda si vuelve con «atrás» sin pagar. En Mis reservas está lo que quedó
 * guardado, hasta qué hora y el botón para pagarlo.
 */
export function openCheckout(checkout, navigate, { back = '/mis-reservas' } = {}) {
  if (checkout.provider === 'simulado') {
    const url = new URL(checkout.url, window.location.origin);
    navigate(url.pathname + url.search);
    return;
  }
  leavePage(checkout.url, { back });
}
