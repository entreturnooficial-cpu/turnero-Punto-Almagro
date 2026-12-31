import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('resumen', () => {
  it('muestra ingresos, ocupación, pendientes, ingresos por consultorio y próximos días', async () => {
    mockApi(adminApi());
    renderApp('/admin/resumen');
    expect(await screen.findByText('Cómo viene noviembre.')).toBeInTheDocument();
    expect(screen.getByText('$320.000')).toBeInTheDocument();
    expect(screen.getByText('62%')).toBeInTheDocument();
    expect(screen.getByText('1 profesional esperando')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Box 1: $200.000' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jue 26/11 · 8 a 12 h' })).toBeInTheDocument();
  });

  it('manda los recordatorios de mañana', async () => {
    mockApi(adminApi({ 'POST /stats/reminders': () => [200, { sent: 2 }] }));
    renderApp('/admin/resumen');
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: /Enviar recordatorios de mañana/ }));
    expect(await screen.findByText('Se enviaron 2 recordatorios.')).toBeInTheDocument();
  });

  it('la tarjeta "Solicitudes nuevas" lleva a Profesionales', async () => {
    mockApi(adminApi());
    renderApp('/admin/resumen');
    await userEvent.setup().click(await screen.findByRole('button', { name: /Solicitudes nuevas/ }));
    expect(await screen.findByRole('heading', { name: 'Profesionales', level: 1 })).toBeInTheDocument();
  });
});
