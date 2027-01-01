import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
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

// Faltan más de 3 días, que es hasta cuándo se puede cambiar.
const lunes = reservation({ id: 'r2', date: '2026-11-30', service: 'Sesión de kinesiología' });

describe('cambiar de día', () => {
  it('muestra los horarios libres de la misma duración y mueve el turno', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /bookings/mine': () => [200, { reservations: [lunes] }],
        'POST /bookings/r2/reschedule': (body) => [200, { reservation: { ...lunes, ...body } }],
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

  it('ofrece solo su mismo consultorio', async () => {
    mockApi(
      tenantApi({
        'GET /bookings/mine': () => [200, { reservations: [{ ...lunes, box: { id: 'b2', name: 'Box 2' } }] }],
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
    expect(within(dialog).getByText(/El cambio es dentro del mismo consultorio/)).toBeInTheDocument();
  });

  it('un turno lejano abre en su fecha y se pueden pedir más días, hasta donde se reserva', async () => {
    const lejano = reservation({ id: 'r3', date: '2026-12-22', service: 'Sesión de kinesiología' });
    const asked = [];
    // Se reserva hasta el 15 de enero: lo que sigue llega trabado.
    const agenda = (_b, q) => {
      asked.push([q.get('from'), q.get('to')]);
      const data = agendaFor(q);
      for (const day of data.days)
        if (day.date > '2027-01-15')
          for (const id of Object.keys(day.boxes))
            day.boxes[id] = day.boxes[id].map((it) => ({ ...it, locked: true }));
      return [200, data];
    };
    mockApi(
      tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [lejano] }], 'GET /agenda': agenda }),
    );
    renderApp('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cambiar de día' }, { timeout: 4000 }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar de día' });
    expect(await within(dialog).findByText(/22 de diciembre · mismo día/)).toBeInTheDocument();
    expect(asked).toEqual([['2026-12-22', '2027-01-11']]);
    const later = 'Más adelante todavía no se puede: cada lunes se habilita una semana más.';
    expect(within(dialog).queryByText(later)).not.toBeInTheDocument(); // quedan días para pedir

    await user.click(within(dialog).getByRole('button', { name: 'Ver días anteriores' }));
    expect(await within(dialog).findByText(/15 de diciembre/)).toBeInTheDocument();
    expect(asked[1]).toEqual(['2026-12-15', '2026-12-21']);
    // De a una semana, hasta mañana.
    for (const [from, text] of [
      ['2026-12-08', 'Martes 8 de diciembre'],
      ['2026-12-01', 'Martes 1 de diciembre'],
      ['2026-11-26', 'Jueves 26 de noviembre'],
    ]) {
      await user.click(within(dialog).getByRole('button', { name: 'Ver días anteriores' }));
      expect(await within(dialog).findByText(text)).toBeInTheDocument();
      expect(asked.at(-1)[0]).toBe(from);
    }
    expect(within(dialog).queryByRole('button', { name: 'Ver días anteriores' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Ver más días' }));
    expect(await within(dialog).findByText(/15 de enero/)).toBeInTheDocument();
    expect(asked.at(-1)).toEqual(['2027-01-12', '2027-02-01']);
    expect(within(dialog).queryByText(/16 de enero/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Ver más días' })).not.toBeInTheDocument();
    expect(within(dialog).getByText(later)).toBeInTheDocument();
  });

  it('si ya usó los cambios permitidos no ofrece cambiarlo', async () => {
    mockApi(
      tenantApi({
        'GET /settings': () => [200, { settings: { ...settings, rescheduleMax: 1 } }],
        'GET /bookings/mine': () => [200, { reservations: [{ ...lunes, rescheduleCount: 1 }] }],
      }),
    );
    renderApp('/mis-reservas');
    expect(await screen.findByText(/Sesión de kinesiología/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cambiar de día' })).not.toBeInTheDocument();
  });
});
