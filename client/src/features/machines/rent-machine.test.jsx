import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, machines, reservation, tenantApi } from '../../test/fixtures.js';

const at = (hour) => hour * 60;
const span = (from, to) => ({ start: at(from), end: at(to) });
const NAME = 'Alquilar Radiofrecuencia';
const next = reservation({ id: 't1', date: '2026-12-10' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Las horas de t1 (de 8 a 12) para la radiofrecuencia. */
const slot = (over) => [
  200,
  {
    machine: { id: 'm1', name: 'Radiofrecuencia', pricePerHour: 3000 },
    ...span(8, 12),
    busy: [],
    mine: [],
    minMinutes: 60,
    removable: true,
    ...over,
  },
];

/** Abre la ventana de alquilar. turns: sus reservas; over: lo que cambia de la API. */
async function openRent({ turns = [next], ...over } = {}) {
  const fetch = mockApi(
    tenantApi({
      'GET /bookings/mine': () => [200, { reservations: turns }],
      'GET /bookings/t1/machines/m1/hours': () => slot(),
      ...over,
    }),
  );
  renderApp('/equipos');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: NAME }));
  const dialog = within(await screen.findByRole('dialog', { name: NAME }));
  const hour = (name) => dialog.findByRole('button', { name: new RegExp(`^${name} h`) });
  return { fetch, user, dialog, hour };
}

describe('alquilar una máquina por horas', () => {
  it('elige el turno y las horas, y paga solo esas horas', async () => {
    const rental = { machine: 'm1', name: 'Radiofrecuencia', date: next.date, ...span(10, 12) };
    const checkout = { id: 'c1', provider: 'simulado', amount: 6000, url: '/pago/simulado?checkout=c1' };
    const { fetch, user, dialog, hour } = await openRent({
      turns: [
        next,
        reservation({ id: 't2', date: '2026-12-03', ...span(12, 16) }),
        reservation({ id: 't3', status: 'pendiente_pago', holdUntil: '2026-11-25T13:15:00Z' }),
        reservation({ id: 't4', date: '2026-11-20' }),
      ],
      'POST /bookings/t1/machines': () => [201, { checkout }],
      'GET /payments/checkouts/c1': () => [
        200,
        { checkout: { ...checkout, kind: 'maquina', status: 'abierto', rental }, reservations: [next] },
      ],
    });

    // Solo los confirmados que no terminaron, el más cercano primero.
    const turns = await dialog.findByLabelText('¿En qué turno lo vas a usar?');
    expect([...turns.options].map((o) => o.text)).toEqual([
      'Elegí un turno',
      'Jue 3/12 · Box 2 · 12 a 16 h',
      'Jue 10/12 · Box 2 · 8 a 12 h',
    ]);
    await user.selectOptions(turns, 't1');
    expect(await dialog.findByRole('button', { name: 'Elegí las horas' })).toBeDisabled();
    expect(dialog.getByRole('status')).toHaveTextContent('Todavía no elegiste horas$0');

    await user.click(await hour('10 a 11'));
    await user.click(await hour('11 a 12'));
    expect(dialog.getByRole('status')).toHaveTextContent('10 a 12 h · 2 horas$6.000');
    expect(dialog.getByText(/Si lo quitás del turno con 7 días o más/)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Pagar $6.000 con Mercado Pago' }));

    expect(await screen.findByRole('heading', { name: 'Pagar equipo' })).toBeInTheDocument();
    expect(screen.getByText(/10:00 a 12:00/)).toHaveTextContent('Radiofrecuencia');
    expect(screen.getByText(/En tu turno/)).toHaveTextContent('Box 2 · Jueves 10 de diciembre');
    const [, sent] = fetch.mock.calls.find(([, o]) => o.method === 'POST');
    expect(JSON.parse(sent.body)).toEqual({ machineId: 'm1', ...span(10, 12) });
  });

  it('muestra las ocupadas, las que ya son suyas y el mínimo; con un solo turno ya viene elegido', async () => {
    const { user, dialog, hour } = await openRent({
      'GET /bookings/t1/machines/m1/hours': () =>
        slot({ busy: [span(8, 9)], mine: [span(11, 12)], minMinutes: 120, removable: false }),
    });
    expect(await hour('8 a 9')).toBeDisabled();
    expect(await hour('8 a 9')).toHaveTextContent('Ocupada');
    expect(await hour('11 a 12')).toHaveTextContent('Ya es tuya');
    expect(dialog.getByText(/Se alquila por 2 horas como mínimo\./)).toBeInTheDocument();
    await user.click(await hour('9 a 10'));
    expect(dialog.getByRole('status')).toHaveTextContent('9 a 11 h · 2 horas');
    // Falta poco para el turno: lo dice antes de pagar.
    expect(dialog.getByText(/después no lo vas a poder quitar/)).toBeInTheDocument();
  });

  it('si el precio cambió mientras elegía, lo dice en vez de llevarla a pagar otra cosa', async () => {
    const checkout = { id: 'c1', provider: 'simulado', amount: 4500, url: '/pago/simulado?checkout=c1' };
    const { user, dialog, hour } = await openRent({
      'POST /bookings/t1/machines': () => [201, { checkout }],
    });
    await user.click(await hour('10 a 11'));
    await user.click(dialog.getByRole('button', { name: 'Pagar $3.000 con Mercado Pago' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'El precio del equipo cambió: ahora son $4.500.',
    );
    expect(dialog.getByRole('button', { name: 'Elegí las horas' })).toBeDisabled();
  });

  it('si otra la tomó recién, lo dice y vuelve a mostrar las horas', async () => {
    let busy = [];
    const { user, dialog, hour } = await openRent({
      'GET /bookings/t1/machines/m1/hours': () => slot({ busy }),
      'POST /bookings/t1/machines': () => {
        busy = [span(10, 11)];
        return [
          409,
          { error: { code: 'CONFLICT', message: 'El equipo «Radiofrecuencia» ya está reservado.' } },
        ];
      },
    });
    await user.click(await hour('10 a 11'));
    await user.click(dialog.getByRole('button', { name: 'Pagar $3.000 con Mercado Pago' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'El equipo «Radiofrecuencia» ya está reservado.',
    );
    await waitFor(async () => expect(await hour('10 a 11')).toBeDisabled());
    expect(dialog.getByRole('button', { name: 'Elegí las horas' })).toBeDisabled();
  });

  it('sin turnos, manda a reservar un consultorio', async () => {
    const { dialog } = await openRent({ turns: [] });
    expect(await dialog.findByText(/Primero reservá un consultorio/)).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'Agendá tu espacio' })).toHaveAttribute('href', '/agenda');
  });

  it('una máquina sin precio no se alquila', async () => {
    mockApi(
      tenantApi({
        'GET /catalog/machines': () => [200, { machines: [{ ...machines[0], pricePerHour: 0 }] }],
      }),
    );
    renderApp('/equipos');
    expect(await screen.findByRole('heading', { name: 'Radiofrecuencia' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: NAME })).not.toBeInTheDocument();
  });
});
