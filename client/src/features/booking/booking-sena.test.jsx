import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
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

/** Con esos ajustes de seña; cada turno del Box 1 de 8 a 12 cuesta $40.000. */
const senaApi = (rules, mine = []) =>
  tenantApi({
    'GET /settings': () => [200, { settings: { ...settings, ...rules } }],
    'GET /bookings/mine': () => [200, { reservations: mine }],
  });

describe('desde cuántos turnos se puede dejar seña', () => {
  const PERK = /Fijándolo 4 semanas podés pagar ahora solo el 30%/;

  it('un turno suelto se paga completo; fijándolo 4 semanas se puede dejar la seña', async () => {
    mockApi(senaApi({ depositFrom: 4 }));
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    const sena = () => dialog.getByRole('button', { name: /Seña del 30%/ });
    expect(sena()).toBeDisabled();
    expect(sena()).toHaveTextContent('Reservando 4 turnos o más juntos');
    expect(dialog.getByText(PERK)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: /Todo ahora/ })).toBeEnabled();
    expect(dialog.queryByRole('button', { name: '8 semanas' })).not.toBeInTheDocument();

    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    await dialog.findByText('4 turnos');
    expect(sena()).toBeEnabled();
    expect(sena()).toHaveTextContent('$48.000'); // el 30 % de $160.000
    expect(dialog.queryByText(PERK)).not.toBeInTheDocument();
  });

  it('si no se usa la seña, ni se nombra', async () => {
    mockApi(senaApi({ depositFrom: null }));
    renderApp('/agenda/b1?vista=dia');
    const dialog = within(await openBooking(userEvent.setup()));
    expect(dialog.getByRole('button', { name: /Todo ahora/ })).toBeEnabled();
    expect(dialog.queryByText(/[Ss]eña/)).not.toBeInTheDocument();
    expect(dialog.queryByText(PERK)).not.toBeInTheDocument();
  });

  it('con «hasta pagar no reserva otro», varios juntos se pagan completos; salvo que la seña sea para eso', async () => {
    mockApi(senaApi({ maxBalances: 0 }));
    const first = renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    let dialog = within(await openBooking(user));
    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    await dialog.findByText('4 turnos');
    expect(dialog.getByRole('button', { name: /Seña del 30%/ })).toBeDisabled();
    expect(dialog.getByText(/Con seña se reserva un turno por vez/)).toBeInTheDocument();
    first.unmount();

    mockApi(senaApi({ maxBalances: 0, depositFrom: 4 }));
    renderApp('/agenda/b1?vista=dia');
    dialog = within(await openBooking(user));
    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    await dialog.findByText('4 turnos');
    expect(dialog.getByRole('button', { name: /Seña del 30%/ })).toBeEnabled();
  });

  it('si un día sumado se ocupa, ya no alcanza para la seña; y si el servidor la rechaza, vuelve a elegir', async () => {
    let taken = false;
    const day = (date) => (taken && date === '2026-11-28' ? [] : undefined);
    const api = senaApi({ depositFrom: 4 });
    const agenda = api['GET /agenda'];
    mockApi({
      ...api,
      'GET /agenda': (b, q) => {
        const [status, body] = agenda(b, q);
        const days = body.days.map((d) =>
          day(d.date) ? { ...d, boxes: { ...d.boxes, b1: day(d.date) } } : d,
        );
        return [status, { ...body, days }];
      },
      'POST /bookings': () => {
        taken = true;
        const message = 'Con seña se reservan 4 turnos o más juntos. Para reservar estos 3, pagá el total.';
        return [409, { error: { code: 'DEPOSIT_NOT_ALLOWED', message } }];
      },
    });
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    await user.click(dialog.getByRole('button', { name: /Agregar días/ }));
    for (const name of [/Jueves 26 .*: libre/, /Viernes 27 .*: libre/, /Sábado 28 .*: libre/])
      await user.click(await dialog.findByRole('button', { name }));
    const sena = () => dialog.getByRole('button', { name: /Seña del 30%/ });
    expect(sena()).toBeEnabled();
    await user.click(sena());
    await user.click(dialog.getByRole('checkbox', { name: /Acepto los/ }));
    await user.click(dialog.getByRole('button', { name: /^Pagar/ }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Con seña se reservan 4 turnos o más juntos');
    expect(dialog.getByRole('heading', { name: '¿Cuánto pagás ahora?' })).toBeInTheDocument();
    await waitFor(() => expect(sena()).toBeDisabled());
  });

  it('no ofrece la seña por fijarlo si después el tope no la deja usar', async () => {
    mockApi(senaApi({ depositFrom: 4, depositCap: 100000 }));
    renderApp('/agenda/b1?vista=dia');
    const dialog = within(await openBooking(userEvent.setup()));
    expect(dialog.queryByText(PERK)).not.toBeInTheDocument();
  });
});

describe('tope de la seña', () => {
  it('una reserva de más del tope se paga completa: la seña queda apagada y dice por qué', async () => {
    mockApi(senaApi({ depositCap: 150000 }));
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    const sena = () => within(dialog).getByRole('button', { name: /Seña del 30%/ });

    // Solo este día: $40.000, se puede dejar seña.
    expect(sena()).toBeEnabled();

    // 4 semanas: $160.000, se paga completa.
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    await within(dialog).findByText('4 turnos');
    expect(sena()).toBeDisabled();
    expect(sena()).toHaveTextContent('Las reservas de más de $150.000 se pagan completas');
    expect(within(dialog).getByRole('button', { name: /Todo ahora/ })).toBeEnabled();
  });

  it('suma lo que ya debe de otras reservas', async () => {
    // Una reserva de $200.000 con saldo pendiente.
    mockApi(senaApi({ depositCap: 280000 }, [reservation({ total: 200000, paid: 60000, balance: 140000 })]));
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
