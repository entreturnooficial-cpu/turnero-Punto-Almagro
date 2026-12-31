import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, settings, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openBooking(user) {
  await user.click(
    await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
  );
  return screen.getByRole('dialog', { name: 'Reservar turno' });
}

/** Seña con tope de $280.000; cada turno del Box 1 de 8 a 12 cuesta $40.000. */
const cappedApi = (mine) =>
  tenantApi({
    'GET /settings': () => [200, { settings: { ...settings, depositCap: 280000 } }],
    'GET /bookings/mine': () => [200, { reservations: mine }],
  });

describe('tope de la seña', () => {
  it('una reserva de más del tope se paga completa: la seña queda apagada y dice por qué', async () => {
    mockApi(cappedApi([]));
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    const sena = () => within(dialog).getByRole('button', { name: /Seña del 30%/ });

    // 4 semanas: $160.000, se puede dejar seña.
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    await within(dialog).findByText('4 turnos');
    expect(sena()).toBeEnabled();

    // 8 semanas: $320.000, se paga completa.
    await user.click(within(dialog).getByRole('button', { name: '8 semanas' }));
    await within(dialog).findByText('8 turnos');
    expect(sena()).toBeDisabled();
    expect(sena()).toHaveTextContent('Las reservas de más de $280.000 se pagan completas');
    expect(within(dialog).getByRole('button', { name: /Todo ahora/ })).toBeEnabled();
  });

  it('suma lo que ya debe de otras reservas', async () => {
    // Una reserva de $200.000 con saldo pendiente.
    mockApi(cappedApi([reservation({ total: 200000, paid: 60000, balance: 140000 })]));
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    const sena = () => within(dialog).getByRole('button', { name: /Seña del 30%/ });

    // Solo este día: $200.000 + $40.000 = $240.000, se puede dejar seña.
    expect(sena()).toBeEnabled();

    // 4 semanas: $200.000 + $160.000 = $360.000, se paga completa.
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    await within(dialog).findByText('4 turnos');
    expect(sena()).toBeDisabled();
    expect(sena()).toHaveTextContent(
      'Con seña, lo que tenés sin terminar de pagar puede sumar hasta $280.000 (ya tenés $200.000): esta reserva se paga completa',
    );
  });
});
