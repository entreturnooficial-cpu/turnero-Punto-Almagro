/* Entrada pública liviana de payments: ir a pagar por Mercado Pago (sin pantallas, para no crear ciclos de imports). */
export { paymentsApi } from './api/payments.api.js';
export { openCheckout } from './utils/openCheckout.js';
