import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi, refund } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

describe('devoluciones automáticas', () => {
  it('una devolución de Mercado Pago trabada muestra el motivo y se puede reintentar', async () => {
    let status = 'fallida';
    const fetch = mockApi(
      adminApi({
        'GET /refunds': () => [
          200,
          {
            refunds:
              status === 'fallida'
                ? [refund({ method: 'mp', status: 'fallida', lastError: 'Saldo insuficiente en la cuenta' })]
                : [],
          },
        ],
        'POST /refunds/f1/retry': () => {
          status = 'hecha';
          return [200, { refund: { id: 'f1', status: 'hecha' } }];
        },
      }),
    );
    renderApp('/admin/pagos');
    const user = userEvent.setup();
    expect(await screen.findByText(/Saldo insuficiente en la cuenta/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Intentar ahora' }));
    expect(await screen.findByText('Listo: se devolvieron $40.000.')).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(([url, o]) => o.method === 'POST' && url.endsWith('/refunds/f1/retry')),
    ).toBe(true);
  });

  it('una devolución que el sistema está haciendo no pide nada', async () => {
    mockApi(
      adminApi({
        'GET /refunds': () => [200, { refunds: [refund({ method: 'mp', status: 'procesando' })] }],
      }),
    );
    renderApp('/admin/pagos');
    expect(await screen.findByText('El sistema la está devolviendo por Mercado Pago.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ya la devolví/ })).not.toBeInTheDocument();
  });
});
