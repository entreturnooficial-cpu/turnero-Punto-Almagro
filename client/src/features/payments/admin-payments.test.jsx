import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi, detail, stats } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const body = (fetch, path) => {
  const call = fetch.mock.calls.find(([url, o]) => o.method === 'POST' && url.endsWith(path));
  return call && (call[1].body ? JSON.parse(call[1].body) : {});
};

describe('pagos', () => {
  it('lista saldos y devoluciones con sus montos, sin nada de transferencias', async () => {
    mockApi(adminApi());
    renderApp('/admin/pagos');
    expect(await screen.findByRole('heading', { name: /Saldos pendientes/ })).toHaveTextContent('1');
    expect(screen.queryByRole('heading', { name: /Transferencias/ })).not.toBeInTheDocument();
    const rows = screen.getAllByRole('article');
    expect(within(rows[0]).getByText('$28.000')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Ya la devolví/ })).toBeInTheDocument();
    expect(screen.getByText('Lo cobraste en efectivo: devolvelo vos y marcalo.')).toBeInTheDocument();
  });

  it('marca una devolución como hecha', async () => {
    mockApi(
      adminApi({
        'POST /refunds/f1/done': () => [200, { refund: { id: 'f1', status: 'hecha' } }],
      }),
    );
    renderApp('/admin/pagos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Ya la devolví/ }));
    await user.click(screen.getByRole('button', { name: 'Sí, ya la devolví' }));
    expect(
      await screen.findByText('Devolución de $40.000 registrada. Se le avisó a Laura Gómez.'),
    ).toBeInTheDocument();
  });

  it('registra el pago de un saldo en efectivo desde el detalle del turno', async () => {
    const balance = stats().balances[0];
    const fetch = mockApi(
      adminApi({
        'GET /bookings/r6': () => [200, { reservation: balance }],
        'POST /bookings/r6/balance': () => [200, { reservation: { ...balance, paid: 40000 } }],
      }),
    );
    renderApp('/admin/pagos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Vie 27/11, 8 a 12 h · Box 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' });
    await user.click(
      await within(dialog).findByRole('button', { name: 'Registrar saldo cobrado en efectivo' }),
    );
    expect(within(dialog).getByText(/te pagó en efectivo el saldo de/)).toHaveTextContent('$28.000');
    expect(screen.queryByRole('radio', { name: 'Transferencia' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText('Saldo registrado. Se le avisó por mail.')).toBeInTheDocument();
    expect(body(fetch, '/bookings/r6/balance')).toEqual({ method: 'efectivo' });
  });

  it('cancela una reserva como administración devolviendo todo', async () => {
    const confirmed = detail({
      id: 'r8',
      date: '2026-11-26',
      status: 'confirmada',
      paid: 40000,
      balance: 0,
      payments: [],
    });
    mockApi(
      adminApi({
        'GET /stats': () => [200, stats({ balances: [], refunds: [], next: [confirmed] })],
        'GET /bookings/r8': () => [200, { reservation: confirmed }],
        'POST /bookings/r8/cancel': () => [
          200,
          { reservation: { ...confirmed, status: 'cancelada' }, refund: { amount: 40000 } },
        ],
      }),
    );
    renderApp('/admin/resumen');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Jue 26\/11/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' });
    await user.click(await within(dialog).findByRole('button', { name: 'Cancelar reserva' }));
    expect(screen.getByText(/se devuelve todo lo abonado \(\$40\.000\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar reserva' }));
    expect(await screen.findByText('Reserva cancelada. Se le avisó por mail.')).toBeInTheDocument();
  });

  it('sin pendientes lo dice en cada sección', async () => {
    mockApi(
      adminApi({
        'GET /stats': () => [200, stats({ balances: [], refunds: [] })],
        'GET /refunds': () => [200, { refunds: [] }],
      }),
    );
    renderApp('/admin/pagos');
    expect(await screen.findByText('No hay saldos pendientes.')).toBeInTheDocument();
    expect(await screen.findByText('No hay devoluciones pendientes.')).toBeInTheDocument();
  });
});
