/**
 * Lleva a pagar. Con Mercado Pago real sale de la app hacia el checkout; en modo simulado
 * (desarrollo sin credenciales) la API devuelve un link a /pago/simulado y se navega adentro,
 * sin recargar.
 */
export function openCheckout(checkout, navigate) {
  if (checkout.provider === 'simulado') {
    const url = new URL(checkout.url, window.location.origin);
    navigate(url.pathname + url.search);
    return;
  }
  window.location.assign(checkout.url);
}
