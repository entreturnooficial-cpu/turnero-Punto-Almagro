import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { mockApi } from '../test/renderApp.jsx';
import { NOW, tenantApi } from '../test/fixtures.js';
import { App } from './App.jsx';
import { queryClient } from './queryClient.js';
import { router } from './router.jsx';

/* La app entera, con la configuración de verdad: lo que pasa cuando se corta la señal o vence la sesión. */
describe('la sesión y los cortes', () => {
  let answer;
  const open = async (path) => {
    await router.navigate(path);
    render(<App />);
  };
  const expire = () => [401, { error: { code: 'UNAUTHORIZED', message: 'Tu sesión venció.' } }];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    queryClient.clear();
    answer = {};
    mockApi(
      tenantApi({
        'GET /auth/session': (...x) => answer.session?.(...x) ?? tenantApi()['GET /auth/session'](...x),
        'GET /bookings/mine': (...x) => answer.mine?.(...x) ?? [200, { reservations: [] }],
        'POST /auth/logout': () => answer.logout?.() ?? [204],
      }),
    );
  });
  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sin conexión, lo que se toca se intenta en el momento: no queda esperando para hacerse solo después', async () => {
    onlineManager.setOnline(false);
    const cancel = vi.fn(() => Promise.reject(new Error('No pudimos conectarnos.')));
    const observer = new MutationObserver(queryClient, { mutationFn: cancel });
    await expect(observer.mutate()).rejects.toThrow('No pudimos conectarnos.');
    onlineManager.setOnline(true);
    await new Promise((done) => setTimeout(done, 20));
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('si falla al volver a preguntar quién es, la pantalla sigue como estaba', async () => {
    await open('/mis-reservas');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis reservas' })).toBeInTheDocument();
    answer.session = () => [503, { error: { message: 'Ocurrió un error inesperado.' } }];
    await queryClient.refetchQueries({ queryKey: ['session'] }).catch(() => {});
    expect(screen.getByRole('heading', { level: 1, name: 'Mis reservas' })).toBeInTheDocument();
    expect(screen.queryByText('Ocurrió un error inesperado.')).not.toBeInTheDocument();
  }, 15_000);

  it('si vence, lo dice y después vuelve a donde estaba', async () => {
    await open('/mis-reservas');
    await screen.findByRole('heading', { level: 1, name: 'Mis reservas' });
    answer.mine = expire;
    await queryClient.refetchQueries({ queryKey: ['reservations'] });
    expect(await screen.findByText(/^Tu sesión venció\. Ingresá de nuevo/)).toBeInTheDocument();
    expect(router.state.location.state.from).toBe('/mis-reservas');
  });

  it('también si venció con la página quieta: al volver se sabe sin que nada dé error', async () => {
    await open('/mis-reservas');
    await screen.findByRole('heading', { level: 1, name: 'Mis reservas' });
    answer.session = () => [200, { user: null }];
    await queryClient.refetchQueries({ queryKey: ['session'] });
    expect(await screen.findByText(/^Tu sesión venció\. Ingresá de nuevo/)).toBeInTheDocument();
    expect(router.state.location.state.from).toBe('/mis-reservas');
  });

  it('si sale, quien entra después no cae en la pantalla de la anterior', async () => {
    await open('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Tu cuenta' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Salir' }));
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    expect(screen.queryByText(/Tu sesión venció/)).not.toBeInTheDocument();
    expect(router.state.location.state).toBeNull();
  });

  it('si no se pudo cerrar la sesión, no muestra que salió', async () => {
    answer.logout = () => [503, { error: { message: 'Ocurrió un error inesperado.' } }];
    await open('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Tu cuenta' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Salir' }));
    expect(await screen.findByText('No pudimos cerrar la sesión. Probá de nuevo.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ingresar' })).not.toBeInTheDocument();
  });

  it('/admin lleva a la agenda', async () => {
    const yanina = { name: 'Yanina', role: 'admin', status: 'aprobado' };
    answer.session = () => [200, { user: yanina }];
    await router.navigate('/admin');
    render(<App />);
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/admin/agenda'));
  });
});
