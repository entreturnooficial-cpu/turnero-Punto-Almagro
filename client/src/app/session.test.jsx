import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MutationObserver, onlineManager } from '@tanstack/react-query';
import { mockApi } from '../test/renderApp.jsx';
import { NOW, laura, reservation, tenantApi } from '../test/fixtures.js';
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
        'POST /auth/password': () => answer.password?.() ?? [200, { user: laura }],
        'PATCH /auth/me': () => answer.me?.() ?? [200, { user: laura }],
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

  it('si sale mientras se estaba preguntando quién es, la respuesta que llega tarde no la vuelve a meter', async () => {
    await open('/mis-reservas');
    const user = userEvent.setup();
    await screen.findByRole('heading', { level: 1, name: 'Mis reservas' });
    let arrive;
    answer.session = () => new Promise((done) => (arrive = () => done([200, { user: laura }])));
    await user.click(screen.getByRole('button', { name: 'Tu cuenta' })); // al abrirla se pregunta de nuevo
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Salir' }));
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    // El pedido se corta: esa respuesta puede traer la cookie renovada, y quedaría puesta.
    const asked = globalThis.fetch.mock.calls.filter(([url]) => url.endsWith('/auth/session'));
    expect(asked.at(-1)[1].signal.aborted).toBe(true);
    await act(async () => arrive());
    await new Promise((done) => setTimeout(done, 30));
    expect(screen.getByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
  });

  it('si sale mientras se guardan sus datos, sale recién cuando eso terminó', async () => {
    await open('/mis-reservas');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Tu cuenta' }));
    const box = within(await screen.findByRole('dialog'));
    let done;
    answer.me = () => new Promise((ok) => (done = () => ok([200, { user: laura }])));
    answer.logout = vi.fn(() => [204]);
    await user.type(box.getByLabelText('Teléfono'), '11 4444-7777');
    await user.click(box.getByRole('button', { name: 'Guardar' }));
    await user.click(box.getByRole('button', { name: 'Salir' }));
    await waitFor(() => expect(box.getByRole('button', { name: 'Salir' })).toBeDisabled());
    expect(answer.logout).not.toHaveBeenCalled();
    await act(async () => done());
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    expect(screen.queryByText(/Tu sesión venció/)).not.toBeInTheDocument();
    expect(screen.getByText('Listo: guardamos tus datos.')).toBeInTheDocument();
  });

  describe('cambiar la contraseña con otros pedidos en camino', () => {
    const TITLE = { level: 1, name: 'Mis reservas' };
    const mine = [200, { reservations: [reservation({ date: '2026-12-10' })] }];
    /** Deja un pedido en camino, que salió con la cookie de antes. Devuelve cómo contestarle que esa ya no vale. */
    async function leaveOnePending() {
      let reply;
      answer.mine = () => new Promise((done) => (reply = () => done(expire())));
      act(() => void queryClient.refetchQueries({ queryKey: ['reservations'] }));
      await waitFor(() => expect(reply).toBeDefined());
      answer.mine = () => mine; // con la nueva, anda
      return () => act(async () => reply());
    }
    async function fillPassword() {
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Tu cuenta' }));
      await user.click(screen.getByRole('button', { name: /^Cambiarla/ }));
      await user.type(screen.getByLabelText('Contraseña actual'), 'demo1234');
      await user.type(screen.getByLabelText('Contraseña nueva'), 'otraClave123');
      await user.click(screen.getByRole('button', { name: 'Guardar la contraseña' }));
    }

    it('el que salió con la de antes se pide otra vez, y no la saca de donde estaba', async () => {
      await open('/mis-reservas');
      await screen.findByRole('heading', TITLE);
      const reply = await leaveOnePending();
      await fillPassword();
      await screen.findByText('Listo: tu contraseña quedó cambiada.');
      await reply();
      expect(await screen.findByText('Tenés 1 turno próximo.')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/mis-reservas');
    });

    it('si ese 401 llega antes que la respuesta, vuelve sola a donde estaba', async () => {
      await open('/mis-reservas');
      await screen.findByRole('heading', TITLE);
      const reply = await leaveOnePending();
      let done;
      answer.password = () => new Promise((ok) => (done = () => ok([200, { user: laura }])));
      await fillPassword();
      await reply();
      expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
      await act(async () => done());
      expect(await screen.findByRole('heading', TITLE)).toBeInTheDocument();
      expect(screen.getByText('Listo: tu contraseña quedó cambiada.')).toBeInTheDocument();
    });

    it('si toca «Salir» antes de que conteste, sale recién cuando contestó: su cookie nueva no la vuelve a meter', async () => {
      await open('/mis-reservas');
      await screen.findByRole('heading', TITLE);
      let done;
      answer.password = () => new Promise((ok) => (done = () => ok([200, { user: laura }])));
      answer.logout = vi.fn(() => [204]);
      await fillPassword();
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Cerrar' }));
      // Al abrirla no pregunta quién es: con la cookie de antes contesta que nadie, y no llegaba a tocar «Salir».
      answer.session = () => [200, { user: null }];
      await user.click(screen.getByRole('button', { name: 'Tu cuenta' }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Salir' }));
      await new Promise((ok) => setTimeout(ok, 30));
      expect(screen.getByRole('heading', TITLE)).toBeInTheDocument();
      expect(answer.logout).not.toHaveBeenCalled();
      await act(async () => done());
      expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
      expect(screen.getByText('Listo: tu contraseña quedó cambiada.')).toBeInTheDocument();
      expect(answer.logout).toHaveBeenCalledTimes(1);
      await new Promise((ok) => setTimeout(ok, 30));
      expect(screen.getByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    });

    it('si se cortó y el navegador lo mandó otra vez con la cookie de antes, al ingresar sabe cuál probar', async () => {
      await open('/mis-reservas');
      await screen.findByRole('heading', TITLE);
      answer.password = expire;
      await fillPassword();
      expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
      expect(screen.getByText(/probá con la nueva y, si no entrás, con la de antes/)).toBeInTheDocument();
      expect(router.state.location.state.from).toBe('/mis-reservas');
    });

    it('las otras pestañas siguen como estaban: se enteran, pero no se abren de nuevo', async () => {
      const tab = new BroadcastChannel('punto-almagro-sesion');
      const heard = [];
      tab.onmessage = ({ data }) => heard.push(data);
      await open('/mis-reservas');
      await screen.findByRole('heading', TITLE);
      await fillPassword();
      await waitFor(() => expect(heard).toEqual(['clave'])); // con «cambio» se recargan, y se pierde lo que se escribía
      // Y si la cambiaron en la otra: lo que esta había pedido con la de antes se pide otra vez.
      const reply = await leaveOnePending();
      tab.postMessage('clave');
      await new Promise((ok) => setTimeout(ok, 200)); // lo que tarda en llegar, también con la compu ocupada
      await reply();
      expect(await screen.findByText('Tenés 1 turno próximo.')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/mis-reservas');
      tab.close();
    });
  });

  it('/admin lleva a la agenda', async () => {
    const yanina = { name: 'Yanina', role: 'admin', status: 'aprobado' };
    answer.session = () => [200, { user: yanina }];
    await router.navigate('/admin');
    render(<App />);
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/admin/agenda'));
  });
});
