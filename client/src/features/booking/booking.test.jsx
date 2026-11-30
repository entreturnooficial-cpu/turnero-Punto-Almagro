import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, reservation, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const held = (over) =>
  reservation({
    id: 'r9',
    box: { id: 'b1', name: 'Box 1' },
    status: 'pendiente_pago',
    paid: 0,
    balance: 40000,
    holdUntil: '2026-11-25T13:15:00Z',
    ...over,
  });

async function openBooking(user) {
  // La agenda puede tardar en cargar con la máquina ocupada (corre en paralelo con otros tests).
  await user.click(
    await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
  );
  return screen.getByRole('dialog', { name: 'Reservar turno' });
}

describe('reservar en dos pasos (solo Mercado Pago)', () => {
  it('por Mercado Pago (simulado): reserva, paga y ve el turno confirmado', async () => {
    let checkoutStatus = 'abierto';
    const fetch = mockApi(
      tenantApi({
        'POST /bookings': () => [
          201,
          {
            reservations: [held({ method: 'mp' })],
            amountDue: 12000,
            checkout: {
              id: 'c1',
              url: 'http://localhost:5173/pago/simulado?checkout=c1',
              provider: 'simulado',
              amount: 12000,
            },
          },
        ],
        'GET /payments/checkouts/c1': () => [
          200,
          {
            checkout: { id: 'c1', kind: 'reserva', amount: 12000, status: checkoutStatus },
            reservations: [held({ status: checkoutStatus === 'aprobado' ? 'confirmada' : 'pendiente_pago' })],
          },
        ],
        'POST /payments/simulated/c1': (body) => {
          checkoutStatus = body.approve ? 'aprobado' : 'abierto';
          return [200, {}];
        },
      }),
    );
    renderApp('/agenda');
    const user = userEvent.setup();
    const dialog = await openBooking(user);

    expect(within(dialog).getByText('Miércoles 25 de noviembre')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Seña del 30%/ }));
    // No hay paso de "cómo pagás": se paga siempre por Mercado Pago.
    expect(within(dialog).getByText('Revisá y confirmá')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Transferencia/ })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Mercado Pago (tarjeta o dinero en cuenta)')).toBeInTheDocument();

    const pay = within(dialog).getByRole('button', { name: 'Pagar $12.000 con Mercado Pago' });
    expect(pay).toBeDisabled(); // sin aceptar los términos
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(pay);

    expect(await screen.findByText('Pago de prueba · sin Mercado Pago')).toBeInTheDocument();
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body).toEqual({
      boxId: 'b1',
      dates: ['2026-11-25'],
      start: 480,
      end: 720,
      payType: 'sena',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 3,
    });

    await user.click(screen.getByRole('button', { name: 'Aprobar el pago' }));
    expect(await screen.findByRole('heading', { name: '¡Turno reservado!' })).toBeInTheDocument();
  });

  it('fija el turno varias semanas y saltea las ocupadas', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [200, agendaFor(q, { busy: ['2026-12-09'] })],
        'POST /bookings': () => [
          409,
          {
            error: {
              code: 'CONFLICT',
              message: 'El horario del Miércoles 2 de diciembre ya no está disponible. Elegí otro.',
            },
          },
        ],
      }),
    );
    renderApp('/agenda');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    expect(
      await within(dialog).findByText('Las fechas ocupadas se saltean. Se reservan 3 de 4.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('3 semanas', { exact: false })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Pagar $120.000 con Mercado Pago' }));

    // El servidor dice que una fecha se ocupó: se muestra el aviso y se puede volver a elegir.
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('ya no está disponible');
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body.dates).toEqual(['2026-11-25', '2026-12-02', '2026-12-16']);
  });

  it('muestra los términos encima de la reserva sin cerrarla', async () => {
    mockApi(tenantApi());
    renderApp('/agenda');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('button', { name: /Mercado Pago/ }));
    await user.click(within(dialog).getByRole('button', { name: 'términos y condiciones' }));
    const terms = screen.getByRole('dialog', { name: 'Términos y condiciones' });
    expect(within(terms).getByText('Respetá el horario reservado.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Términos y condiciones' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Reservar turno' })).toBeInTheDocument();
  });
});
