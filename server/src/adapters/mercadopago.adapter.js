import crypto from 'node:crypto';
import { MercadoPagoConfig, Preference, Payment, PaymentRefund } from 'mercadopago';

/**
 * Cliente mínimo de Mercado Pago (Checkout Pro) con el pase de una cuenta: la conectada por la dueña o
 * MP_ACCESS_TOKEN. Los tests lo reemplazan por uno falso con la misma forma.
 *   createPreference(body) → { id, init_point }
 *   getPayment(id)         → pago (status, transaction_amount, currency_id, external_reference…)
 *   searchPayments(ref)    → pagos con ese external_reference
 */
export function createMercadoPagoClient({ accessToken }) {
  const newConfig = () => new MercadoPagoConfig({ accessToken, options: { timeout: 10000 } });
  const config = newConfig();
  const preference = new Preference(config);
  const payment = new Payment(config);
  // Las devoluciones, con una configuración aparte: el paquete deja guardada ahí la clave de cada una y la
  // repite en los pedidos que siguen. Con una sola para todo, los cobros que venían después de una devolución
  // salían con la clave de esa devolución.
  const refunds = new PaymentRefund(newConfig());
  return {
    /** Devuelve una parte (o todo) de un pago. La clave fija hace que repetirla no devuelva dos veces. */
    async refundPayment(paymentId, amount, idempotencyKey) {
      const r = await refunds.create({
        payment_id: paymentId,
        body: { amount },
        requestOptions: { idempotencyKey },
      });
      return { id: String(r.id), status: r.status };
    },
    async createPreference(body) {
      const p = await preference.create({ body });
      return { id: p.id, init_point: p.init_point };
    },
    getPayment: (id) => payment.get({ id }),
    async searchPayments(externalReference) {
      const r = await payment.search({ options: { external_reference: externalReference } });
      return r.results ?? [];
    },
  };
}

/**
 * Valida la firma x-signature de las notificaciones (webhooks) de Mercado Pago.
 * Manifiesto: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" firmado con HMAC-SHA256 y la clave secreta.
 */
export function isValidSignature({ secret, signature, requestId, dataId }) {
  if (!signature) return false;
  const parts = Object.fromEntries(
    signature.split(',').map((kv) => {
      const [k, ...v] = kv.trim().split('=');
      return [k, v.join('=')];
    }),
  );
  if (!parts.ts || !parts.v1) return false;
  const id = /^[a-z0-9]+$/i.test(String(dataId ?? '')) ? String(dataId).toLowerCase() : dataId;
  let manifest = '';
  if (id) manifest += `id:${id};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${parts.ts};`;
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
