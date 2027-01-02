import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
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

const next = reservation({ id: 'r2', date: '2026-12-10', box: { id: 'b1', name: 'Box 1' } });
const old = reservation({
  id: 'r0',
  date: '2026-11-10',
  status: 'confirmada',
  fulfilled: true,
  upcoming: false,
  paid: 40000,
  balance: 0,
});
const cancelled = reservation({
  id: 'r3',
  date: '2026-11-28',
  status: 'cancelada',
  cancel: { rule: 'Cancelás con menos de 7 días de anticipación: la seña no se devuelve.', refund: 0 },
});

describe('mis reservas', () => {
  it('separa las próximas del historial con su estado y lo pagado', async () => {
    mockApi(tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [old, next, cancelled] }] }));
    renderApp('/mis-reservas');
    expect(await screen.findByText('Tenés 1 turno próximo.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Historial 2' })).toBeInTheDocument();
    expect(screen.getByText('Cancelada')).toBeInTheDocument();
    expect(screen.getByText('$12.000 de $40.000')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /^Mar 10\/11/ }));
    expect(screen.getByText('Cumplida')).toBeInTheDocument();
    expect(screen.getByText('$40.000 de $40.000')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Agregar a Google Calendar/ })).toHaveAttribute(
      'href',
      expect.stringContaining('dates=20261210T080000%2F20261210T120000'),
    );
  });

  it('marca las reservadas juntas: «Semanal» o «Varios días»', async () => {
    const group = (id, date, groupId) => reservation({ id, date, groupId, box: { id: 'b1', name: 'Box 1' } });
    mockApi(
      tenantApi({
        'GET /bookings/mine': () => [
          200,
          {
            reservations: [
              group('a1', '2026-11-26', 'g1'),
              group('a2', '2026-11-27', 'g1'),
              group('b1', '2026-12-02', 'g2'),
              group('b2', '2026-12-09', 'g2'),
            ],
          },
        ],
      }),
    );
    renderApp('/mis-reservas');
    expect(await screen.findByText('Tenés 4 turnos próximos.')).toBeInTheDocument();
    expect(screen.getAllByText('Varios días')).toHaveLength(2);
    expect(screen.getAllByText('Semanal')).toHaveLength(2);
  });

  it('cancela viendo antes cuánto le devuelven', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /bookings/mine': () => [200, { reservations: [next] }],
        'GET /bookings/r2/refund-preview': () => [
          200,
          { amount: 12000, rule: 'Cancelás con 7 días o más de anticipación: se devuelve todo lo abonado.' },
        ],
        'POST /bookings/r2/cancel': () => [
          200,
          { reservation: { ...next, status: 'cancelada' }, refund: { amount: 12000 } },
        ],
      }),
    );
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));
    const dialog = screen.getByRole('dialog', { name: 'Cancelar reserva' });
    expect(await within(dialog).findByText('$12.000')).toBeInTheDocument();
    expect(within(dialog).getByText(/se devuelve todo lo abonado/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar' }));
    expect(await screen.findByText(/Reserva cancelada. Te devolvemos \$12\.000/)).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(([url, o]) => url.endsWith('/bookings/r2/cancel') && o.method === 'POST'),
    ).toBe(true);
  });

  it('paga el saldo por Mercado Pago', async () => {
    mockApi(
      tenantApi({
        'GET /bookings/mine': () => [200, { reservations: [next] }],
        'POST /bookings/r2/balance': () => [
          200,
          {
            checkout: {
              id: 'c7',
              url: 'http://localhost:5173/pago/simulado?checkout=c7',
              provider: 'simulado',
              amount: 28000,
            },
          },
        ],
        'GET /payments/checkouts/c7': () => [
          200,
          { checkout: { id: 'c7', kind: 'saldo', amount: 28000, status: 'abierto' }, reservations: [next] },
        ],
      }),
    );
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pagar saldo $28.000' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Pagar saldo' })).getByRole('button', {
        name: 'Pagar $28.000',
      }),
    );
    expect(await screen.findByText('Pago de prueba · sin Mercado Pago')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pagar saldo', level: 1 })).toBeInTheDocument();
  });

  it('muestra aparte el saldo de un turno que ya pasó y deja pagarlo', async () => {
    const owing = { ...old, id: 'r9', date: '2026-11-12', paid: 12000, balance: 28000 };
    mockApi(tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [old, owing, next] }] }));
    renderApp('/mis-reservas');
    const title = await screen.findByRole('heading', { name: 'Saldos de turnos que ya pasaron' });
    const section = title.nextElementSibling;
    expect(within(section).getAllByRole('article')).toHaveLength(1);
    await userEvent.setup().click(within(section).getByRole('button', { name: 'Pagar saldo $28.000' }));
    expect(screen.getByRole('dialog', { name: 'Pagar saldo' })).toBeInTheDocument();
    // El historial queda solo con lo que ya está pago.
    const history = screen.getByRole('heading', { name: 'Historial 1', hidden: true }).nextElementSibling;
    expect(within(history).getByText('Mar 10/11')).toBeInTheDocument();
  });

  it('sin reservas invita a reservar', async () => {
    mockApi(tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [] }] }));
    renderApp('/mis-reservas');
    expect(
      await screen.findByText('Elegí un horario libre en la agenda y reservalo en dos pasos.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver horarios libres' })).toHaveAttribute('href', '/agenda');
  });
});
