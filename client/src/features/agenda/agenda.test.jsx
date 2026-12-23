import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('agenda de la inquilina', () => {
  it('muestra el día con libres, su turno y ocupados, y su próximo turno', async () => {
    mockApi(tenantApi());
    renderApp('/agenda');
    expect(await screen.findByRole('heading', { name: 'Reservá tu box' })).toBeInTheDocument();
    expect(screen.getByText('Hola, Laura')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00 por \$40\.000/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tu turno en Box 2/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Box 1 de 12:00 a 16:00: ocupado/ })).toBeInTheDocument();
    expect(screen.getByText(/Tu próximo turno · Hoy/)).toBeInTheDocument();
    expect(screen.getByText('Turnos de 4 h · $10.000 la hora')).toBeInTheDocument();
  });

  it('cambia de día con las flechas y la tira de días', async () => {
    mockApi(tenantApi());
    renderApp('/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Día siguiente' }));
    expect(screen.getByRole('heading', { name: 'Jueves 26 de noviembre' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Domingo 29 de noviembre/ }));
    expect(await screen.findByText('Este día el consultorio está cerrado.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(screen.getByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
  });

  it('en un horario ocupado se anota en la lista de espera', async () => {
    const fetch = mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: true }] }));
    renderApp('/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Box 1 de 12:00 a 16:00: ocupado/ }));
    const dialog = screen.getByRole('dialog', { name: 'Horario ocupado' });
    await user.click(within(dialog).getByRole('button', { name: 'Avisame si se libera' }));
    expect(await screen.findByText('Listo: te avisamos si se libera.')).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/waitlist/toggle'));
    expect(JSON.parse(call[1].body)).toEqual({ boxId: 'b1', date: '2026-11-25', start: 720, end: 960 });
  });

  it('si ya está en la lista, puede salir', async () => {
    mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: false }] }));
    renderApp('/agenda');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Box 2 de 12:00 a 16:00: ocupado. Ya te avisamos/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Salir de la lista' }));
    expect(await screen.findByText('Saliste de la lista de espera.')).toBeInTheDocument();
  });

  it('el encabezado de cada box muestra qué tiene', async () => {
    mockApi(tenantApi());
    renderApp('/agenda');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Qué tiene Box 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Box 1' });
    expect(within(dialog).getByText('Camilla y lavamanos.')).toBeInTheDocument();
    expect(within(dialog).getByText('4 horas · $40.000')).toBeInTheDocument();
  });

  it('arriba y en el cartel de cada box muestra el precio de su categoría, no el general', async () => {
    mockApi(tenantApi({ 'GET /agenda': (_b, q) => [200, { ...agendaFor(q), pricePerHour: 8000 }] }));
    renderApp('/agenda');
    expect(await screen.findByText('Turnos de 4 h · $8.000 la hora')).toBeInTheDocument();
    expect(screen.queryByText(/\$10\.000 la hora/)).not.toBeInTheDocument();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Qué tiene Box 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Box 1' });
    expect(within(dialog).getByText('4 horas · $32.000')).toBeInTheDocument();
    expect(within(dialog).getByText('$8.000')).toBeInTheDocument();
    expect(within(dialog).queryByText('$10.000')).not.toBeInTheDocument();
  });

  it('un box con precio propio: arriba muestra de cuánto a cuánto y el cartel, el del box', async () => {
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => {
          const a = agendaFor(q);
          return [
            200,
            { ...a, pricePerHour: 8000, boxes: [a.boxes[0], { ...a.boxes[1], pricePerHour: 12000 }] },
          ];
        },
      }),
    );
    renderApp('/agenda');
    expect(await screen.findByText('Turnos de 4 h · $8.000 a $12.000 la hora')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Qué tiene Box 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Box 2' });
    expect(within(dialog).getByText('4 horas · $48.000')).toBeInTheDocument();
    expect(within(dialog).getByText('$12.000')).toBeInTheDocument();
  });
});
