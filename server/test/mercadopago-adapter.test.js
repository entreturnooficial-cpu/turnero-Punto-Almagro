import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMercadoPagoClient } from '../src/adapters/mercadopago.adapter.js';

// El paquete `mercadopago` es el de verdad. Lo único falso es internet: anota cada pedido y contesta que salió bien.
let sent;
beforeEach(() => {
  sent = [];
  vi.stubGlobal('fetch', async (url, { headers, body }) => {
    const { pathname } = new URL(url);
    sent.push({ path: pathname, key: headers['X-Idempotency-Key'], amount: JSON.parse(body).amount });
    return Response.json({ id: sent.length, status: 'approved' }, { status: 201 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('claves de los pedidos a Mercado Pago', () => {
  const connect = () => createMercadoPagoClient({ accessToken: 'TEST-inventado' });

  it('la clave de una devolución no se repite en los cobros que vienen después', async () => {
    const mp = connect();
    await mp.createPreference({ items: [{ title: 'Reserva 1' }] });
    await mp.refundPayment('1001', 10000, 'devolucion-1');
    await mp.createPreference({ items: [{ title: 'Reserva 2' }] });
    await mp.createPreference({ items: [{ title: 'Reserva 3' }] });

    const keys = sent.map((r) => r.key);
    expect(keys[1]).toBe('devolucion-1');
    expect(new Set(keys).size).toBe(4); // cada pedido, con la suya
  });

  it('cada devolución va con su clave y, si se reintenta, con la misma', async () => {
    const mp = connect();
    await mp.refundPayment('1001', 10000, 'devolucion-1');
    await mp.refundPayment('1001', 10000, 'devolucion-1');
    await mp.refundPayment('1002', 5000, 'devolucion-2');

    expect(sent).toEqual([
      { path: '/v1/payments/1001/refunds', key: 'devolucion-1', amount: 10000 },
      { path: '/v1/payments/1001/refunds', key: 'devolucion-1', amount: 10000 },
      { path: '/v1/payments/1002/refunds', key: 'devolucion-2', amount: 5000 },
    ]);
  });
});
