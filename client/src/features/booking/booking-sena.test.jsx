import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, reservation, settings, tenantApi } from '../../test/fixtures.js';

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

  it('si las últimas semanas todavía no se pueden reservar, lo dice: no están ocupadas', async () => {
    // Con una semana de anticipación: hasta el domingo 6/12.
    const open = (d) => (d.date <= '2026-12-06' ? d : { ...d, boxes: { ...d.boxes, b1: lock(d.boxes.b1) } });
    const lock = (items) => items.map((it) => ({ ...it, locked: true }));
    mockApi({
      ...senaApi({ depositFrom: 4, bookingWeeksAhead: 1 }),
      'GET /agenda': (_b, q) => {
        const body = agendaFor(q);
        return [200, { ...body, days: body.days.map(open) }];
      },
    });
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    const note = await dialog.findByText(/Se reservan 2 de 4/);
    expect(note).toHaveTextContent('Por ahora se puede reservar hasta el Dom 6/12. Se reservan 2 de 4.');
    expect(note).not.toHaveTextContent('ocupadas');
    expect(dialog.getAllByText(/todavía no se puede reservar/)).toHaveLength(2);
    expect(dialog.queryByText(/ocupado o cerrado/)).not.toBeInTheDocument();
    // Se van a reservar dos: con esos no alcanza para la seña.
    expect(dialog.getByRole('button', { name: /Seña del 30%/ })).toBeDisabled();
    expect(dialog.getByRole('button', { name: /Seña del 30%/ })).toHaveTextContent(
      'Reservando 4 turnos o más juntos',
    );
  });

  it('en un rato publicado solo para ese día no ofrece fijarlo', async () => {
    mockApi({
      ...senaApi({ depositFrom: 4 }),
      'GET /agenda': (_b, q) => {
        const body = agendaFor(q);
        const extra = (it) => (it.kind === 'libre' ? { ...it, extra: true } : it);
        const days = body.days.map((d) => ({ ...d, boxes: { ...d.boxes, b1: d.boxes.b1.map(extra) } }));
        return [200, { ...body, days }];
      },
    });
    renderApp('/agenda/b1?vista=dia');
    const dialog = within(await openBooking(userEvent.setup()));
    expect(dialog.getByRole('button', { name: /Seña del 30%/ })).toHaveTextContent(/Reservando 4 turnos/);
    expect(dialog.queryByText(PERK)).not.toBeInTheDocument();
  });

  it('con «hasta pagar no reserva otro», a quien debe se lo dice antes de elegir', async () => {
    mockApi(
      senaApi({ depositFrom: 4, maxBalances: 0 }, [
        reservation({ total: 40000, paid: 20000, balance: 20000 }),
      ]),
    );
    renderApp('/agenda/b1?vista=dia');
    const dialog = within(await openBooking(userEvent.setup()));
    await waitFor(() => expect(dialog.getByRole('button', { name: /Todo ahora/ })).toBeDisabled());
    expect(dialog.getByRole('button', { name: /Todo ahora/ })).toHaveTextContent('Primero terminá de pagar');
  });

  it('si no se abre Mercado Pago, para reintentar sigue diciendo lo que se paga por todos', async () => {
    let booked = false;
    const mine = (it) => (booked && it.start === 480 ? { ...it, kind: 'reserva', mine: true, ref: {} } : it);
    mockApi({
      ...senaApi({ depositFrom: 4 }),
      'GET /agenda': (_b, q) => {
        const body = agendaFor(q);
        const days = body.days.map((d) => ({ ...d, boxes: { ...d.boxes, b1: d.boxes.b1.map(mine) } }));
        return [200, { ...body, days }];
      },
      'POST /bookings': (b) => {
        booked = true;
        const made = b.dates.map((date, i) => ({ id: `n${i}`, date, total: 40000, deposit: 12000 }));
        return [201, { reservations: made, checkout: null }];
      },
    });
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    await dialog.findByText('4 turnos');
    await user.click(dialog.getByRole('button', { name: /Seña del 30%/ }));
    await user.click(dialog.getByRole('checkbox', { name: /Acepto los/ }));
    await user.click(dialog.getByRole('button', { name: 'Pagar $48.000 con Mercado Pago' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('no pudimos abrir Mercado Pago');
    expect(dialog.getByRole('button', { name: 'Pagar $48.000 con Mercado Pago' })).toBeInTheDocument();
  });

  it('no ofrece la seña por fijarlo a quien ya llegó al tope de reservas con saldo', async () => {
    mockApi(
      senaApi({ depositFrom: 4, maxBalances: 1 }, [
        reservation({ total: 200000, paid: 60000, balance: 140000 }),
      ]),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    await waitFor(() => expect(dialog.queryByText(PERK)).not.toBeInTheDocument());
    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    await dialog.findByText('4 turnos');
    expect(dialog.getByRole('button', { name: /Seña del 30%/ })).toHaveTextContent(/ya tenés 1/);
  });

  it('si el precio cambió mientras elegía, no se cobra otra cosa: muestra el nuevo y vuelve a elegir', async () => {
    const sent = [];
    mockApi({
      ...senaApi({ depositFrom: 1 }),
      'POST /bookings': (b) => {
        sent.push(b.total);
        const message =
          'El precio cambió recién: ahora el turno sale $60.000. Revisalo y elegí de nuevo cuánto pagar.';
        return [409, { error: { code: 'PRICE_CHANGED', message, details: { price: 60000 } } }];
      },
    });
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    await user.click(await dialog.findByRole('button', { name: /\$40\.000/ }));
    await user.click(dialog.getByRole('checkbox', { name: /Acepto los/ }));
    await user.click(dialog.getByRole('button', { name: /^Pagar/ }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('ahora el turno sale $60.000');
    await user.click(dialog.getByRole('button', { name: /Todo.*\$60\.000|Total.*\$60\.000|\$60\.000/ }));
    expect(dialog.getByRole('button', { name: /^Pagar \$60\.000/ })).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: /^Pagar/ }));
    await waitFor(() => expect(sent).toEqual([40000, 60000]));
  });
});
