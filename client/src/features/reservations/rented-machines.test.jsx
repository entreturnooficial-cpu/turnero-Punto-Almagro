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

const wholeTurn = { machine: 'm2', name: 'Radiofrecuencia', pricePerHour: 3000 };
const rented = { machine: 'm1', name: 'Sculp', pricePerHour: 3000, start: 600, end: 720, amount: 6000 };
const turn = reservation({ id: 't1', date: '2026-12-10', machines: [wholeTurn, rented], total: 58000 });
const QUIT = 'Quitar Sculp de 10 a 12 h';
const removal = { amount: 6000, allowed: true, rule: 'Se devuelve todo lo que pagaste por el equipo.' };
const sentTo = (fetch) =>
  fetch.mock.calls.filter(([, o]) => o.method === 'POST').map(([url, o]) => [url, JSON.parse(o.body)]);

const openMine = (over, r = turn) => {
  const fetch = mockApi(tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [r] }], ...over }));
  renderApp('/mis-reservas');
  return fetch;
};

describe('máquinas alquiladas en Mis reservas', () => {
  it('dice a qué hora la tiene y la quita, mostrando antes cuánto vuelve', async () => {
    const fetch = openMine({
      'GET /bookings/t1/machines/m1/refund-preview': (_b, q) => [
        q.get('start') === '600' ? 200 : 400,
        removal,
      ],
      'POST /bookings/t1/machines/m1/remove': () => [200, { reservation: turn, refund: removal }],
    });
    const user = userEvent.setup();
    const quit = await screen.findByRole('button', { name: QUIT });
    expect(quit.closest('p')).toHaveTextContent('Con Sculp de 10 a 12 h · $6.000');
    expect(screen.getByText('Con Radiofrecuencia')).toBeInTheDocument(); // esa va con el turno: sin «Quitar»
    expect(screen.getAllByRole('button', { name: /^Quitar/ })).toHaveLength(1);
    await user.click(quit);
    const dialog = within(screen.getByRole('dialog', { name: 'Quitar el equipo' }));
    expect(await dialog.findByText('$6.000')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Sí, quitarlo' }));
    expect(await screen.findByText(/Te devolvemos \$6\.000\./)).toBeInTheDocument();
    expect(sentTo(fetch)).toEqual([['/api/bookings/t1/machines/m1/remove', { start: 600 }]]);
    // Ya no está: no vuelve a preguntar cuánto se devuelve por ella.
    expect(fetch.mock.calls.filter(([url]) => url.includes('refund-preview'))).toHaveLength(1);
  });

  it('con poca señal, la ventana se cierra apenas la quitó: no espera a que se traiga todo de nuevo', async () => {
    let removed = false;
    openMine({
      'GET /bookings/mine': () => (removed ? new Promise(() => {}) : [200, { reservations: [turn] }]),
      'GET /bookings/t1/machines/m1/refund-preview': () => [200, removal],
      'POST /bookings/t1/machines/m1/remove': () => {
        removed = true;
        return [200, { reservation: turn, refund: removal }];
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: QUIT }));
    await user.click(await screen.findByRole('button', { name: 'Sí, quitarlo' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/Te devolvemos \$6\.000\./)).toBeInTheDocument();
  });

  it('si ya es tarde, explica por qué no se puede', async () => {
    openMine({
      'GET /bookings/t1/machines/m1/refund-preview': () => [
        200,
        { allowed: false, amount: 0, rule: 'Faltan menos de 7 días para el turno.' },
      ],
    });
    await userEvent.setup().click(await screen.findByRole('button', { name: QUIT }));
    const dialog = within(screen.getByRole('dialog', { name: 'Quitar el equipo' }));
    expect(await dialog.findByText('Faltan menos de 7 días para el turno.')).toBeInTheDocument();
    expect(dialog.queryByText('Te devolvemos')).not.toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Sí, quitarlo' })).toBeDisabled();
  });

  it('en un turno que ya pasó no ofrece quitarla', async () => {
    openMine({}, { ...turn, date: '2026-11-20', fulfilled: true, balance: 0 });
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Vie 20\/11/ })); // está en el historial
    expect(screen.getByText(/Sculp de 10 a 12 h/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: QUIT })).not.toBeInTheDocument();
  });
});

it('la administradora la ve en la agenda y en el detalle, y la puede quitar', async () => {
  const agenda = (q) => {
    const found = adminAgendaFor(q);
    const today = found.days.find((d) => d.date === TODAY);
    if (today)
      today.boxes.b1[0].reservation.machines = [
        { name: 'Radiofrecuencia' },
        { name: 'Sculp', start: 600, end: 720 },
      ];
    return found;
  };
  const r = detail({ date: '2026-12-10', machines: [wholeTurn, rented] });
  const fetch = mockApi(
    adminApi({
      'GET /agenda': (_b, q) => [200, agenda(q)],
      'GET /bookings/r5': () => [200, { reservation: r }],
      'GET /bookings/r5/machines/m1/refund-preview': () => [200, removal],
      'POST /bookings/r5/machines/m1/remove': () => [200, { reservation: r, refund: removal }],
    }),
  );
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  const slot = await screen.findByRole(
    'button',
    { name: /Laura Gómez, Con Radiofrecuencia, Con Sculp de 10 a 12 h, Saldo \$20\.000/ },
    { timeout: 4000 },
  );
  expect(within(slot).getByText('Con Sculp de 10 a 12 h')).toBeInTheDocument();
  await user.click(slot);
  const dialog = await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' });
  const list = within(dialog).getByText('Equipos').nextElementSibling;
  expect(list).toHaveTextContent('Radiofrecuencia ($3.000/h)');
  expect(list).toHaveTextContent('Sculp de 10 a 12 h ($6.000)');
  await user.click(within(list).getByRole('button', { name: /^Quitar/ }));
  const confirm = within(screen.getByRole('dialog', { name: 'Quitar el equipo' }));
  expect(await confirm.findByText('Se devuelve')).toBeInTheDocument();
  await user.click(confirm.getByRole('button', { name: 'Sí, quitarlo' }));
  expect(await screen.findByText('Equipo quitado del turno. Se le avisó por mail.')).toBeInTheDocument();
  expect(sentTo(fetch)).toEqual([['/api/bookings/r5/machines/m1/remove', { start: 600 }]]);
});
