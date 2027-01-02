import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, settings, tenantApi } from '../../test/fixtures.js';
import { pickHours, splitHours } from './utils/hours.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const at = (hour) => hour * 60;
const span = (from, to) => ({ start: at(from), end: at(to) });

describe('el mínimo de horas', () => {
  it('si es igual al turno, tocar cualquier hora elige el turno entero, y tocarla de nuevo lo saca', () => {
    const hours = splitHours(span(8, 12));
    for (const hour of hours) expect(pickHours(hours, null, hour, 240)).toEqual(span(8, 12));
    expect(pickHours(hours, span(8, 12), hours[2], 240)).toBeNull();
  });

  it('si no entra ni para adelante ni para atrás, elige el rato libre que incluye esa hora', () => {
    const hours = splitHours({ ...span(8, 14), busy: [span(8, 9), span(13, 14)] });
    expect(pickHours(hours, null, hours[2], 240)).toEqual(span(9, 13));
    // Un turno que no es de horas enteras, y un rato en el que de verdad no entra.
    const half = splitHours({ start: at(8), end: at(11) + 30 });
    expect(pickHours(half, null, half[1], 210)).toEqual({ start: at(8), end: at(11) + 30 });
    expect(pickHours(hours, null, hours[2], 300)).toEqual(span(10, 11));
  });
});

it('sin el Mercado Pago conectado lo dice al abrir, no después de elegir las horas', async () => {
  mockApi(
    tenantApi({
      'GET /settings': () => [200, { settings: { ...settings, canCharge: false } }],
      'GET /bookings/mine': () => [200, { reservations: [reservation({ id: 't1', date: '2026-12-10' })] }],
    }),
  );
  renderApp('/equipos');
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Alquilar Radiofrecuencia' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Alquilar Radiofrecuencia' }));
  expect(dialog.getByText(/^Por ahora los equipos no se pueden alquilar desde acá\./)).toBeInTheDocument();
  expect(dialog.queryByRole('combobox')).not.toBeInTheDocument();
});

describe('hasta cuándo se puede quitar el equipo', () => {
  const open = async (cancelDays, removable) => {
    mockApi(
      tenantApi({
        'GET /settings': () => [200, { settings: { ...settings, cancelDays } }],
        'GET /bookings/mine': () => [200, { reservations: [reservation({ id: 't1', date: '2026-12-10' })] }],
        'GET /bookings/t1/machines/m1/hours': () => [
          200,
          {
            machine: { id: 'm1', name: 'Radiofrecuencia', pricePerHour: 3000 },
            ...span(8, 12),
            minMinutes: 60,
            removable,
          },
        ],
      }),
    );
    renderApp('/equipos');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Alquilar Radiofrecuencia' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Alquilar Radiofrecuencia' }));
    return (await dialog.findByText(/El equipo se paga entero/)).textContent;
  };

  it.each([
    [1, true, 'Si lo quitás del turno con 1 día o más de anticipación, se devuelve todo'],
    [0, true, 'Si lo quitás antes de que empiece el turno, se devuelve todo'],
    [1, false, 'Como falta menos de 1 día para ese turno, después no lo vas a poder quitar.'],
    [7, false, 'Como faltan menos de 7 días para ese turno, después no lo vas a poder quitar.'],
  ])('con la anticipación en %i (¿está a tiempo? %s)', async (days, removable, text) => {
    expect(await open(days, removable)).toContain(text);
  });
});
