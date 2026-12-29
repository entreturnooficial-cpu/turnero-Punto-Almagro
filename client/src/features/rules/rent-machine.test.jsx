import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, machines, reservation, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const H = (h) => h * 60;
const turns = [
  reservation({ id: 't1', date: '2026-12-10' }),
  reservation({ id: 't2', date: '2026-12-03', start: H(12), end: H(16) }),
  reservation({ id: 't3', date: '2026-12-04', status: 'pendiente_pago', holdUntil: '2026-11-25T13:15:00Z' }),
  reservation({ id: 't4', date: '2026-11-20', upcoming: false, fulfilled: true }),
];
const hoursOf = (over = {}) => ({
  machine: { id: 'm1', name: 'Radiofrecuencia', pricePerHour: 3000 },
  start: H(8),
  end: H(12),
  busy: [],
  mine: [],
  minMinutes: 60,
  removable: true,
  ...over,
});
const checkout = {
  id: 'c1',
  url: 'http://localhost:5173/pago/simulado?checkout=c1',
  provider: 'simulado',
  amount: 6000,
};
const api = (over = {}) =>
  tenantApi({
    'GET /bookings/mine': () => [200, { reservations: turns }],
    'GET /bookings/t1/machines/m1/hours': () => [200, hoursOf()],
    ...over,
  });
const open = async (user) => {
  await user.click(await screen.findByRole('button', { name: 'Alquilar Radiofrecuencia' }));
  return screen.findByRole('dialog', { name: 'Alquilar Radiofrecuencia' });
};

describe('alquilar una máquina por horas desde «Máquinas»', () => {
  it('elige el turno y las horas, y paga solo eso', async () => {
    const rental = { machine: 'm1', name: 'Radiofrecuencia', date: '2026-12-10', start: H(10), end: H(12) };
    const fetch = mockApi(
      api({
        'POST /bookings/t1/machines': () => [201, { checkout }],
        'GET /payments/checkouts/c1': () => [
          200,
          {
            checkout: { id: 'c1', kind: 'maquina', amount: 6000, status: 'abierto', rental },
            reservations: [turns[0]],
          },
        ],
      }),
    );
    renderApp('/maquinas');
    const user = userEvent.setup();
    const dialog = await open(user);

    // Solo sus turnos confirmados que todavía no pasaron, del más cercano al más lejano.
    const select = await within(dialog).findByRole('combobox', { name: '¿En qué turno la vas a usar?' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Elegí un turno', 'Jue 3/12 · Box 2 · 12 a 16 h', 'Jue 10/12 · Box 2 · 8 a 12 h']);
    await user.selectOptions(select, 't1');
    const pay = await within(dialog).findByRole('button', { name: 'Elegí las horas' });
    expect(pay).toBeDisabled();
    // El total está desde antes de elegir: si apareciera después, las horas se correrían bajo el dedo.
    expect(within(dialog).getByRole('status')).toHaveTextContent('Todavía no elegiste horas$0');
    await user.click(within(dialog).getByRole('button', { name: /^10 a 11 h/ }));
    await user.click(within(dialog).getByRole('button', { name: /^11 a 12 h/ }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('10 a 12 h · 2 horas$6.000');
    expect(within(dialog).getByText(/Si la quitás del turno con 7 días o más/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Pagar $6.000 con Mercado Pago' }));
    expect(await screen.findByRole('heading', { name: 'Pagar máquina' })).toBeInTheDocument();
    expect(screen.getByText(/10:00 a 12:00/)).toHaveTextContent('Radiofrecuencia · 10:00 a 12:00');
    expect(screen.getByText(/En tu turno/)).toHaveTextContent('Box 2 · Jueves 10 de diciembre');
    const sent = fetch.mock.calls.find(([url, o]) => o.method === 'POST' && url.endsWith('/t1/machines'));
    expect(JSON.parse(sent[1].body)).toEqual({ machineId: 'm1', start: H(10), end: H(12) });
  });

  it('muestra las horas ocupadas, las que ya son suyas y el mínimo', async () => {
    mockApi(
      api({
        'GET /bookings/mine': () => [200, { reservations: [turns[0]] }],
        'GET /bookings/t1/machines/m1/hours': () => [
          200,
          hoursOf({
            busy: [{ start: H(8), end: H(9) }],
            mine: [{ start: H(11), end: H(12) }],
            minMinutes: 120,
          }),
        ],
      }),
    );
    renderApp('/maquinas');
    const user = userEvent.setup();
    const dialog = await open(user); // un solo turno: ya viene elegido
    expect(await within(dialog).findByRole('button', { name: /^8 a 9 h ?Ocupada/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /^11 a 12 h ?Ya es tuya/ })).toBeDisabled();
    expect(within(dialog).getByText(/Se alquila por 2 horas como mínimo\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^9 a 10 h/ }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('9 a 11 h · 2 horas');
  });

  it('si otra la tomó recién, lo dice y vuelve a mostrar las horas', async () => {
    let taken = false;
    mockApi(
      api({
        'GET /bookings/mine': () => [200, { reservations: [turns[0]] }],
        'GET /bookings/t1/machines/m1/hours': () => [
          200,
          hoursOf({ busy: taken ? [{ start: H(10), end: H(11) }] : [] }),
        ],
        'POST /bookings/t1/machines': () => {
          taken = true;
          return [409, { error: { code: 'CONFLICT', message: 'Radiofrecuencia ya está reservada.' } }];
        },
      }),
    );
    renderApp('/maquinas');
    const user = userEvent.setup();
    const dialog = await open(user);
    await user.click(await within(dialog).findByRole('button', { name: /^10 a 11 h/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Pagar $3.000 con Mercado Pago' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Radiofrecuencia ya está reservada.');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /^10 a 11 h/ })).toBeDisabled());
    expect(within(dialog).getByRole('button', { name: 'Elegí las horas' })).toBeDisabled();
  });

  it('si falta poco para el turno, avisa antes de pagar que después no la puede quitar', async () => {
    mockApi(
      api({
        'GET /bookings/mine': () => [200, { reservations: [turns[0]] }],
        'GET /bookings/t1/machines/m1/hours': () => [200, hoursOf({ removable: false })],
      }),
    );
    renderApp('/maquinas');
    const dialog = await open(userEvent.setup());
    expect(await within(dialog).findByText(/después no la vas a poder quitar/)).toBeInTheDocument();
  });

  it('sin turnos, manda a reservar un box', async () => {
    mockApi(api({ 'GET /bookings/mine': () => [200, { reservations: [turns[3]] }] }));
    renderApp('/maquinas');
    const dialog = await open(userEvent.setup());
    expect(await within(dialog).findByText(/Primero reservá un box/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Reservar un box' })).toHaveAttribute('href', '/agenda');
  });

  it('una máquina sin precio no se puede alquilar', async () => {
    mockApi(
      api({ 'GET /catalog/machines': () => [200, { machines: [{ ...machines[0], pricePerHour: 0 }] }] }),
    );
    renderApp('/maquinas');
    expect(await screen.findByRole('heading', { name: 'Radiofrecuencia' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Alquilar/ })).not.toBeInTheDocument();
  });
});
