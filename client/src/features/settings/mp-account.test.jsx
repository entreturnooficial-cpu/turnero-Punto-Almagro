import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi } from '../../test/admin-fixtures.js';
import { leavePage } from '../../shared/utils/leavePage.js';

vi.mock('../../shared/utils/leavePage.js', () => ({ leavePage: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(leavePage).mockClear();
});

const connected = {
  mode: 'oauth',
  canConnect: true,
  status: 'conectada',
  account: {
    name: 'Yanina Onzari',
    email: 'yanina@mp.test',
    mpUserId: '777',
    liveMode: true,
    simulated: false,
  },
};

describe('Ajustes → Mercado Pago', () => {
  it('sin conectar: el botón lleva a Mercado Pago a autorizar', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /payments/mp/account/connect': () => [
          200,
          { url: 'https://auth.mercadopago.com.ar/authorization?x=1' },
        ],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Conectar mi Mercado Pago' }));
    expect(leavePage).toHaveBeenCalledWith('https://auth.mercadopago.com.ar/authorization?x=1');
    expect(
      fetch.mock.calls.some(
        ([url, o]) => o.method === 'POST' && url.endsWith('/payments/mp/account/connect'),
      ),
    ).toBe(true);
  });

  it('conectada: muestra la cuenta y se puede desconectar confirmando', async () => {
    let state = connected;
    mockApi(
      adminApi({
        'GET /payments/mp/account': () => [200, state],
        'DELETE /payments/mp/account': () => {
          state = { ...connected, status: 'sin_conectar', account: null };
          return [204, null];
        },
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    expect(await screen.findByText('Yanina Onzari')).toBeInTheDocument();
    expect(screen.getByText('Conectada')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Desconectar' }));
    const dialog = screen.getByRole('dialog', { name: 'Desconectar Mercado Pago' });
    await user.click(within(dialog).getByRole('button', { name: 'Desconectar' }));
    expect(await screen.findByText('Desconectaste tu Mercado Pago.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Conectar mi Mercado Pago' })).toBeInTheDocument();
  });

  it('caída: pide volver a conectar', async () => {
    mockApi(adminApi({ 'GET /payments/mp/account': () => [200, { ...connected, status: 'caida' }] }));
    renderApp('/admin/ajustes');
    expect(await screen.findByText('Hay que volver a conectarla')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver a conectar' })).toBeInTheDocument();
  });

  it('al volver de Mercado Pago avisa cómo salió', async () => {
    mockApi(adminApi({ 'GET /payments/mp/account': () => [200, connected] }));
    const { router } = renderApp('/admin/ajustes?mp=conectada');
    expect(await screen.findByText('Listo: tu Mercado Pago quedó conectado.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe('')); // al recargar no lo dice de nuevo
  });

  it('si la vuelta trae un error, lo muestra', async () => {
    mockApi(adminApi());
    const { router } = renderApp(
      '/admin/ajustes?mp=error&motivo=No+se+autoriz%C3%B3+la+cuenta+de+Mercado+Pago.',
    );
    expect(await screen.findByText('No se autorizó la cuenta de Mercado Pago.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });
});
