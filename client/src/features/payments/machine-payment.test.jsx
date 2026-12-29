import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, tenantApi } from '../../test/fixtures.js';
import { usageLines } from '../invoices/utils/usage.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const turn = reservation({ id: 't1', date: '2026-12-10' });
const rental = { machine: 'm1', name: 'Sculp', date: '2026-12-10', start: 600, end: 720 };
const status = (over) => () => [
  200,
  { checkout: { id: 'c1', kind: 'maquina', amount: 6000, rental, ...over }, reservations: [turn] },
];

describe('vuelta de Mercado Pago al alquilar una máquina', () => {
  it('confirma qué alquiló, a qué hora y en qué turno', async () => {
    mockApi(tenantApi({ 'GET /payments/checkouts/c1': status({ status: 'aprobado' }) }));
    renderApp('/pago/resultado?checkout=c1&status=approved');
    expect(await screen.findByRole('heading', { name: '¡Máquina alquilada!' })).toBeInTheDocument();
    expect(screen.getByText('Sculp').closest('li')).toHaveTextContent('Sculp · 10:00 a 12:00');
    expect(screen.getByText(/En tu turno/)).toHaveTextContent('Box 2 · Jueves 10 de diciembre');
  });

  it('si no se pudo sumar, avisa que se devuelve y que el turno sigue igual', async () => {
    mockApi(tenantApi({ 'GET /payments/checkouts/c1': status({ status: 'sin_maquina' }) }));
    renderApp('/pago/resultado?checkout=c1&status=approved');
    expect(await screen.findByRole('heading', { name: 'Te devolvemos este pago' })).toBeInTheDocument();
    expect(screen.getByText(/Tu turno sigue igual/)).toBeInTheDocument();
  });

  it('si el pago se rechazó, vuelve a pedir la misma máquina y las mismas horas', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /payments/checkouts/c1': status({ status: 'abierto', lastPaymentStatus: 'rejected' }),
        'POST /bookings/t1/machines': () => [
          201,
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
    expect(await screen.findByText(/la máquina no quedó alquilada/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByRole('heading', { name: 'Pagar máquina' })).toBeInTheDocument();
    const [, sent] = fetch.mock.calls.find(([url]) => url.endsWith('/bookings/t1/machines'));
    expect(JSON.parse(sent.body)).toEqual({ machineId: 'm1', start: 600, end: 720 });
  });
});

it('el cartel de «Facturar» suma las horas reales de cada máquina', () => {
  const items = [
    { space: 'Gabinete', start: 480, end: 720, hours: 4, machines: ['Sculp'] },
    {
      space: 'Gabinete',
      start: 480,
      end: 720,
      hours: 4,
      machines: [],
      rentals: [{ name: 'Sculp', hours: 2 }],
    },
  ];
  expect(usageLines(items)).toEqual([
    { label: 'Gabinete', minutes: 480 },
    { label: 'máquina Sculp', minutes: 360 },
  ]);
});
