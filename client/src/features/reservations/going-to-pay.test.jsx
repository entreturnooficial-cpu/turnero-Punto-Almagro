import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { leavePage } from '../../shared/utils/leavePage.js';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, tenantApi } from '../../test/fixtures.js';

/* Yéndose a pagar: si Mercado Pago no abre y toca «atrás», el navegador deja de ir y la página queda como estaba. */
vi.mock('../../shared/utils/leavePage.js', () => ({ leavePage: vi.fn() }));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(leavePage).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const checkout = (amount) => ({ id: 'c1', provider: 'mercadopago', amount, url: 'https://mp.test/pagar' });
const turn = reservation({ id: 't1', date: '2026-12-10' });
const mine = { 'GET /bookings/mine': () => [200, { reservations: [turn] }] };
const went = () =>
  waitFor(() => expect(leavePage).toHaveBeenCalledWith('https://mp.test/pagar', expect.anything()));

it('«Pagar saldo» se puede cerrar, y no se paga dos veces', async () => {
  mockApi(tenantApi({ ...mine, 'POST /bookings/t1/balance': () => [200, { checkout: checkout(28000) }] }));
  renderApp('/mis-reservas');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Pagar saldo $28.000' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Pagar saldo' }));
  await user.click(dialog.getByRole('button', { name: 'Pagar $28.000' }));
  await went();
  expect(dialog.getByRole('status')).toHaveTextContent('Te estamos llevando a Mercado Pago…');
  expect(dialog.getByRole('button', { name: 'Pagar $28.000' })).toBeDisabled();
  await user.click(dialog.getByRole('button', { name: 'Volver' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

describe('si tardó tanto que la cerró y se fue a otra pantalla, no se la saca de ahí', () => {
  /** Una respuesta que llega cuando se llama a arrive. */
  function late(answer) {
    let arrive;
    const wait = new Promise((done) => (arrive = () => done(answer)));
    return [() => wait, () => arrive()];
  }

  it('pagando un saldo', async () => {
    const [balance, arrive] = late([200, { checkout: checkout(28000) }]);
    mockApi(tenantApi({ ...mine, 'POST /bookings/t1/balance': balance }));
    const { router } = renderApp('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Pagar saldo $28.000' }));
    await user.click(screen.getByRole('button', { name: 'Pagar $28.000' }));
    router.navigate('/equipos');
    await screen.findByRole('button', { name: 'Alquilar Radiofrecuencia' });
    arrive();
    await new Promise((done) => setTimeout(done, 50));
    expect(leavePage).not.toHaveBeenCalled();
  });

  it('reservando: le dice que el turno quedó guardado y dónde pagarlo', async () => {
    const holdUntil = '2026-11-25T13:15:00Z';
    const reservations = [reservation({ id: 't1', status: 'pendiente_pago', paid: 0, holdUntil })];
    const [book, arrive] = late([201, { reservations, checkout: checkout(12000) }]);
    mockApi(tenantApi({ ...mine, 'POST /bookings': book }));
    const { router } = renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
    );
    await user.click(screen.getByRole('button', { name: /Seña del 30%/ }));
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pagar $12.000 con Mercado Pago' }));
    router.navigate('/equipos');
    await screen.findByRole('button', { name: 'Alquilar Radiofrecuencia' });
    arrive();
    expect(
      await screen.findByText('Te guardamos el turno hasta las 10:15: pagalo desde Mis reservas.'),
    ).toBeInTheDocument();
    expect(leavePage).not.toHaveBeenCalled();
  });
});

describe('con «atrás»', () => {
  it('al reservar, va a Mis reservas: ahí está lo que quedó guardado, con su botón para pagarlo', async () => {
    const reservations = [reservation({ id: 't1', status: 'pendiente_pago', paid: 0 })];
    mockApi(
      tenantApi({ ...mine, 'POST /bookings': () => [201, { reservations, checkout: checkout(12000) }] }),
    );
    const { router } = renderApp('/equipos');
    await screen.findByRole('heading', { level: 1 });
    await router.navigate('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
    );
    await user.click(screen.getByRole('button', { name: /Seña del 30%/ }));
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pagar $12.000 con Mercado Pago' }));
    await went();
    expect(screen.getByText('Te llevamos a Mercado Pago…')).toBeInTheDocument();
    router.navigate(-1);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis reservas' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('al alquilar un equipo, se cierra', async () => {
    const machine = { id: 'm1', name: 'Radiofrecuencia', pricePerHour: 3000 };
    mockApi(
      tenantApi({
        ...mine,
        'GET /bookings/t1/machines/m1/hours': () => [
          200,
          { machine, start: 480, end: 720, minMinutes: 60, removable: true },
        ],
        'POST /bookings/t1/machines': () => [201, { checkout: checkout(3000) }],
      }),
    );
    const { router } = renderApp('/mis-reservas');
    await screen.findByRole('heading', { level: 1 });
    await router.navigate('/equipos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Alquilar Radiofrecuencia' }));
    await user.click(await screen.findByRole('button', { name: /^8 a 9 h/ }));
    await user.click(screen.getByRole('button', { name: 'Pagar $3.000 con Mercado Pago' }));
    await went();
    router.navigate(-1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe('/equipos');
  });
});
