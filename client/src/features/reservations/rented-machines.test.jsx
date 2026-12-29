import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, TODAY, reservation, tenantApi } from '../../test/fixtures.js';
import { adminAgendaFor, adminApi, detail } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const H = (h) => h * 60;
const rented = { machine: 'm1', name: 'Sculp', pricePerHour: 3000, start: H(10), end: H(12), amount: 6000 };
const included = { machine: 'm2', name: 'Radiofrecuencia', pricePerHour: 3000 };
const posts = (fetch) => fetch.mock.calls.filter(([, o]) => o.method === 'POST').map(([url]) => url);

describe('máquinas alquiladas por horas en Mis reservas', () => {
  const turn = reservation({ id: 't1', date: '2026-12-10', machines: [included, rented], total: 58000 });
  const api = (over) => tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [turn] }], ...over });

  it('dice a qué hora la tiene y la quita mostrando antes cuánto se devuelve', async () => {
    const fetch = mockApi(
      api({
        'GET /bookings/t1/machines/m1/refund-preview': () => [
          200,
          { allowed: true, amount: 6000, rule: 'Se devuelve todo lo que pagaste por la máquina.' },
        ],
        'POST /bookings/t1/machines/m1/remove': () => [
          200,
          { reservation: turn, refund: { allowed: true, amount: 6000 } },
        ],
      }),
    );
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    expect(await screen.findByText('Con Radiofrecuencia')).toBeInTheDocument();
    const quit = screen.getByRole('button', { name: 'Quitar Sculp de 10 a 12 h' });
    expect(quit.closest('p')).toHaveTextContent('Sculp de 10 a 12 h · $6.000');
    await user.click(quit);
    const dialog = screen.getByRole('dialog', { name: 'Quitar la máquina' });
    expect(await within(dialog).findByText('$6.000')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Sí, quitarla' }));
    expect(await screen.findByText(/Quitaste la máquina\. Te devolvemos \$6\.000/)).toBeInTheDocument();
    const [, sent] = fetch.mock.calls.find(([url]) => url.endsWith('/machines/m1/remove'));
    expect(JSON.parse(sent.body)).toEqual({ start: H(10) });
  });

  it('si ya es tarde, explica por qué no se puede', async () => {
    const fetch = mockApi(
      api({
        'GET /bookings/t1/machines/m1/refund-preview': () => [
          200,
          { allowed: false, amount: 0, rule: 'Faltan menos de 7 días para el turno.' },
        ],
      }),
    );
    renderApp('/mis-reservas');
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Quitar Sculp/ }));
    const dialog = screen.getByRole('dialog', { name: 'Quitar la máquina' });
    expect(await within(dialog).findByText('Faltan menos de 7 días para el turno.')).toBeInTheDocument();
    expect(within(dialog).queryByText('Te devolvemos')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Sí, quitarla' })).toBeDisabled();
    expect(posts(fetch)).toEqual([]);
  });

  it('en un turno que ya pasó no ofrece quitarla', async () => {
    mockApi(
      api({
        'GET /bookings/mine': () => [
          200,
          { reservations: [{ ...turn, date: '2026-11-20', upcoming: false, fulfilled: true, balance: 0 }] },
        ],
      }),
    );
    renderApp('/mis-reservas');
    expect(await screen.findByText(/Sculp de 10 a 12 h/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Quitar/ })).not.toBeInTheDocument();
  });
});

describe('máquinas alquiladas por horas para la administradora', () => {
  it('las ve en la agenda y en el detalle, y puede quitarlas', async () => {
    const withMachines = (q) => {
      const agenda = adminAgendaFor(q);
      const today = agenda.days.find((d) => d.date === TODAY);
      if (today)
        today.boxes.b1[0].reservation.machines = [
          { name: 'Radiofrecuencia' },
          { name: 'Sculp', start: H(10), end: H(12) },
        ];
      return agenda;
    };
    const fetch = mockApi(
      adminApi({
        'GET /agenda': (_b, q) => [200, withMachines(q)],
        'GET /bookings/r5': () => [200, { reservation: detail({ machines: [included, rented] }) }],
        'POST /bookings/r5/machines/m1/remove': () => [
          200,
          { reservation: detail(), refund: { allowed: true, amount: 6000 } },
        ],
      }),
    );
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    const slot = await screen.findByRole(
      'button',
      { name: /reserva de Laura Gómez, Con Radiofrecuencia, Con Sculp de 10 a 12 h, Saldo \$20\.000/ },
      { timeout: 4000 },
    );
    expect(within(slot).getByText('Con Sculp de 10 a 12 h')).toBeInTheDocument();
    await user.click(slot);
    const dialog = await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' });
    const machines = within(dialog).getByText('Máquinas').nextElementSibling;
    expect(machines).toHaveTextContent('Radiofrecuencia ($3.000/h)');
    expect(machines).toHaveTextContent('Sculp de 10 a 12 h ($6.000)');
    // La que va por todo el turno no se quita suelta.
    expect(within(machines).getAllByRole('button')).toHaveLength(1);
    await user.click(within(machines).getByRole('button', { name: 'Quitar Sculp de 10 a 12 h' }));
    expect(screen.getByText(/Se devuelve lo que pagó por la máquina \(\$6\.000\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Quitar máquina' }));
    await waitFor(() => expect(posts(fetch)).toEqual(['/api/bookings/r5/machines/m1/remove']));
    expect(await screen.findByText('Máquina quitada del turno. Se le avisó por mail.')).toBeInTheDocument();
  });
});
