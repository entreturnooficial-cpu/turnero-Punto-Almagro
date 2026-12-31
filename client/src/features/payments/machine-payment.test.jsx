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

const turn = reservation({ id: 't1', date: '2026-12-10' });
const rental = { machine: 'm1', name: 'Sculp', date: '2026-12-10', start: 600, end: 720 };

/** La vuelta de Mercado Pago después de pagar una máquina. */
function goBack(checkout, over) {
  const fetch = mockApi(
    tenantApi({
      'GET /payments/checkouts/c1': () => [
        200,
        { checkout: { id: 'c1', kind: 'maquina', amount: 6000, rental, ...checkout }, reservations: [turn] },
      ],
      ...over,
    }),
  );
  renderApp('/pago/resultado?checkout=c1');
  return fetch;
}

describe('pagar una máquina alquilada por horas', () => {
  it('aprobado: dice qué máquina, a qué hora y en qué turno', async () => {
    goBack({ status: 'aprobado' });
    expect(await screen.findByRole('heading', { name: '¡Equipo alquilado!' })).toBeInTheDocument();
    expect(screen.getByText(/10:00 a 12:00/)).toHaveTextContent('Sculp · 10:00 a 12:00');
    expect(screen.getByText(/En tu turno/)).toHaveTextContent('Box 2 · Jueves 10 de diciembre');
  });

  it('si ya no se podía sumar, avisa que se devuelve entero', async () => {
    goBack({ status: 'sin_maquina' });
    expect(await screen.findByRole('heading', { name: 'Te devolvemos este pago' })).toBeInTheDocument();
    expect(screen.getByText(/Te lo devolvemos entero por Mercado Pago/)).toHaveTextContent('$6.000');
  });

  it('rechazado: el turno sigue igual y se puede probar de nuevo con las mismas horas', async () => {
    const fetch = goBack(
      { status: 'abierto', lastPaymentStatus: 'rejected' },
      {
        'POST /bookings/t1/machines': () => [
          409,
          { error: { message: 'El equipo «Sculp» ya está reservado.' } },
        ],
      },
    );
    expect(
      await screen.findByText(/el equipo no quedó alquilado\. Tu turno sigue igual/),
    ).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('El equipo «Sculp» ya está reservado.')).toBeInTheDocument();
    const [, sent] = fetch.mock.calls.find(([, o]) => o.method === 'POST');
    expect(JSON.parse(sent.body)).toEqual({ machineId: 'm1', start: 600, end: 720 });
  });
});
