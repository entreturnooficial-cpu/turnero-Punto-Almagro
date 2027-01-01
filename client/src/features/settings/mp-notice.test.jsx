import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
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

const account = { name: 'Yanina Onzari', simulated: false, liveMode: true };
const OFF = { mode: 'oauth', canConnect: true, canCharge: false, status: 'sin_conectar', account: null };
const DOWN = { ...OFF, status: 'caida', account };
const ON = { ...OFF, canCharge: true, status: 'conectada', account };
const withMp = (state, more) =>
  mockApi(adminApi({ 'GET /payments/mp/account': () => [200, state], ...more }));
const notice = () => screen.queryByText(/^Nadie puede reservar/);

describe('sin Mercado Pago nadie puede reservar: se le avisa a la administradora', () => {
  it.each(['/admin/agenda', '/admin/agenda/b1', '/admin/agenda/todos'])('en %s', async (path) => {
    withMp(OFF);
    renderApp(path);
    const text = await screen.findByText('Nadie puede reservar hasta que conectes tu Mercado Pago.');
    const link = within(text.closest('.mp-notice')).getByRole('link', { name: 'Ir a Ajustes' });
    expect(link).toHaveAttribute('href', '/admin/ajustes');
    expect(await screen.findByRole('link', { name: /1 solicitud nueva/ })).toBeInTheDocument();
  });

  it('también en el Resumen', async () => {
    withMp(OFF);
    renderApp('/admin/resumen');
    expect(
      await screen.findByText('Nadie puede reservar hasta que conectes tu Mercado Pago.'),
    ).toBeInTheDocument();
  });

  it('también si la conexión se cayó', async () => {
    withMp(DOWN);
    renderApp('/admin/agenda');
    expect(
      await screen.findByText('Nadie puede reservar hasta que vuelvas a conectar tu Mercado Pago.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['con la cuenta conectada', () => [200, ON]],
    ['con pagos de prueba', () => [200, { ...OFF, mode: 'simulado', canCharge: true }]],
    ['mientras carga', () => new Promise(() => {})],
    ['si no se pudo saber', () => [500, { error: { message: 'Ocurrió un error inesperado.' } }]],
  ])('%s no aparece', async (_name, answer) => {
    const fetch = withMp(null, { 'GET /payments/mp/account': answer });
    renderApp('/admin/agenda/todos');
    expect(await screen.findByRole('link', { name: /1 solicitud nueva/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(fetch.mock.calls.some(([url]) => url.endsWith('/payments/mp/account'))).toBe(true),
    );
    expect(notice()).not.toBeInTheDocument();
  });
});

describe('Ajustes → Mercado Pago explica qué pasa sin la cuenta', () => {
  it('sin conectar y con la conexión caída', async () => {
    withMp(OFF);
    const { unmount } = renderApp('/admin/ajustes');
    expect(await screen.findByText('Hasta que la conectes, nadie puede reservar.')).toBeInTheDocument();
    unmount();
    withMp(DOWN);
    renderApp('/admin/ajustes');
    expect(await screen.findByText(/nadie puede reservar ni salen las devoluciones/)).toBeInTheDocument();
  });

  it('antes de desconectar avisa por las devoluciones, y el «no se puede» no queda para la próxima', async () => {
    const message = 'Hace menos de una hora alguien empezó a pagar con esta cuenta.';
    withMp(ON, { 'DELETE /payments/mp/account': () => [409, { error: { code: 'CONFLICT', message } }] });
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Desconectar' }));
    const dialog = () => within(screen.getByRole('dialog', { name: 'Desconectar Mercado Pago' }));
    expect(dialog().getByText(/Tampoco van a salir las devoluciones/)).toBeInTheDocument();
    await user.click(dialog().getByRole('button', { name: 'Desconectar' }));
    expect(await dialog().findByRole('alert')).toHaveTextContent(message);
    await user.click(dialog().getByRole('button', { name: 'Volver' }));
    await user.click(screen.getByRole('button', { name: 'Desconectar' }));
    expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
  });
});
