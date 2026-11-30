import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const held = reservation({ id: 'r9', status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T13:15:00Z' });
const status =
  (checkout, reservations = [held]) =>
  () => [200, { checkout: { id: 'c1', kind: 'reserva', amount: 12000, ...checkout }, reservations }];

describe('vuelta de Mercado Pago', () => {
  it('pregunta el estado sincronizando con Mercado Pago y confirma', async () => {
    const fetch = mockApi(tenantApi({ 'GET /payments/checkouts/c1': status({ status: 'aprobado' }) }));
    renderApp('/pago/resultado?checkout=c1&status=approved');
    expect(await screen.findByRole('heading', { name: '¡Turno reservado!' })).toBeInTheDocument();
    expect(screen.getByText('$12.000')).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => url.includes('/payments/checkouts/c1?sync=1'))).toBe(true);
  });

  it('si el pago se rechazó y el turno sigue guardado, ofrece probar de nuevo', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /payments/checkouts/c1': status({ status: 'abierto', lastPaymentStatus: 'rejected' }),
        'POST /bookings/r9/checkout': () => [
          200,
          {
            checkout: {
              id: 'c2',
              url: 'http://localhost:5173/pago/simulado?checkout=c2',
              provider: 'simulado',
            },
          },
        ],
        'GET /payments/checkouts/c2': status({ id: 'c2', status: 'abierto' }),
      }),
    );
    renderApp('/pago/resultado?checkout=c1&status=rejected');
    expect(await screen.findByRole('heading', { name: 'El pago no se completó' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('Pago de prueba · sin Mercado Pago')).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/bookings/r9/checkout'))).toBe(true);
  });

  it('si el pago llegó tarde avisa que se devuelve', async () => {
    mockApi(tenantApi({ 'GET /payments/checkouts/c1': status({ status: 'sin_turno' }) }));
    renderApp('/pago/resultado?checkout=c1');
    expect(await screen.findByRole('heading', { name: 'El pago llegó tarde' })).toBeInTheDocument();
    expect(screen.getByText(/Te vamos a devolver el total/)).toBeInTheDocument();
  });

  it('mientras Mercado Pago no confirma, muestra que está esperando', async () => {
    mockApi(tenantApi({ 'GET /payments/checkouts/c1': status({ status: 'abierto' }) }));
    renderApp('/pago/resultado?checkout=c1');
    expect(await screen.findByRole('heading', { name: 'Confirmando tu pago…' })).toBeInTheDocument();
  });

  it('el pago de prueba rechazado vuelve al resultado como no completado', async () => {
    let state = { status: 'abierto' };
    mockApi(
      tenantApi({
        'GET /payments/checkouts/c1': () => status(state)(),
        'POST /payments/simulated/c1': () => {
          state = { status: 'abierto', lastPaymentStatus: 'rejected' };
          return [200, {}];
        },
      }),
    );
    renderApp('/pago/simulado?checkout=c1');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Rechazar el pago' }));
    expect(await screen.findByRole('heading', { name: 'El pago no se completó' })).toBeInTheDocument();
  });
});
