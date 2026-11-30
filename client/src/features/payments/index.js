/* API pública de la feature payments (Mercado Pago: ir a pagar, vuelta y pago de prueba). */
import './styles/payments.css';

export { paymentsApi } from './api/payments.api.js';
export { openCheckout } from './utils/openCheckout.js';
export { PaymentResultPage } from './pages/PaymentResultPage.jsx';
export { SimulatedPaymentPage } from './pages/SimulatedPaymentPage.jsx';
export { AdminPaymentsPage } from './pages/AdminPaymentsPage.jsx';
