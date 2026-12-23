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

const sabado = reservation({ id: 'r2', date: '2026-11-28', service: 'Sesión de kinesiología' });

describe('cambiar de día', () => {
  it('muestra los horarios libres de la misma duración y mueve el turno', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /bookings/mine': () => [200, { reservations: [sabado] }],
        'POST /bookings/r2/reschedule': (body) => [200, { reservation: { ...sabado, ...body } }],
      }),
    );
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    expect(await screen.findByText(/Sesión de kinesiología/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar de día' }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar de día' });
    const first = (await within(dialog).findAllByRole('radio'))[0];
    expect(within(dialog).getByRole('button', { name: 'Cambiar' })).toBeDisabled();
    await user.click(first);
    await user.click(within(dialog).getByRole('button', { name: 'Cambiar' }));
    expect(await screen.findByText(/el turno cambió de día/)).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/bookings/r2/reschedule'));
    expect(JSON.parse(call[1].body)).toEqual({ boxId: 'b2', date: '2026-11-26', start: 480, end: 720 });
  });

  it('ofrece solo su mismo box', async () => {
    mockApi(
      tenantApi({
        'GET /bookings/mine': () => [
          200,
          { reservations: [{ ...sabado, box: { id: 'b2', name: 'Box 2' } }] },
        ],
      }),
    );
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    expect(await screen.findByText(/Sesión de kinesiología/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cambiar de día' }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar de día' });
    const radios = await within(dialog).findAllByRole('radio');
    expect(radios.length).toBeGreaterThan(0);
    expect(radios.every((r) => r.closest('label').textContent.startsWith('Box 2'))).toBe(true);
    expect(within(dialog).getByText(/El cambio es dentro del mismo box/)).toBeInTheDocument();
  });

  it('si ya usó los cambios permitidos no ofrece cambiarlo', async () => {
    mockApi(
      tenantApi({
        'GET /settings': () => [200, { settings: { ...settings, rescheduleMax: 1 } }],
        'GET /bookings/mine': () => [200, { reservations: [{ ...sabado, rescheduleCount: 1 }] }],
      }),
    );
    renderApp('/mis-reservas');
    expect(await screen.findByText(/Sesión de kinesiología/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cambiar de día' })).not.toBeInTheDocument();
  });
});
