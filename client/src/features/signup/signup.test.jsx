import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { leavePage } from '../../shared/utils/leavePage.js';
import { contrastWithWhite, readable } from '../../shared/site/theme.js';
import { cleanAddress, finalAddress } from './address.js';

vi.mock('../../shared/utils/leavePage.js', () => ({ leavePage: vi.fn() }));

const ARMED = {
  v: 1,
  name: 'Marina Suárez',
  business: 'Consultorio Ñandú',
  email: 'marina@ejemplo.com',
  phone: '11 5555-1234',
  slug: 'consultorio-nandu',
  pending: { photos: true, logo: false },
  setup: {
    subtitle: 'Consultorios en Caballito',
    theme: { color: '#7A2E45', letter: 'clasica' },
    settings: {
      slotHours: 4,
      openMin: 480,
      closeMin: 1200,
      openDays: [1, 2],
      payChoice: 'sena',
      depositPct: 40,
    },
    boxes: [{ name: 'Sala Azul', desc: '', pricePerHour: 9000 }],
    machines: [],
  },
};
const encode = (thing) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(thing))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const free = {
  'GET /signup/plans': () => [200, { trialDays: 3, prices: { mensual: 24999, anual: 249990 } }],
  'GET /signup/address': () => [200, { free: true }],
};

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  leavePage.mockClear();
});

describe('crear la página', () => {
  it('si viene armada, solo pide la contraseña, y la crea en la dirección que eligió', async () => {
    const sent = vi.fn(() => [201, { url: 'https://consultorio-nandu.entreturno.com.ar/entrar#pase' }]);
    mockApi({ ...free, 'POST /signup/trials': sent });
    const { router } = renderApp(`/alta#armado=${encode(ARMED)}`);
    const user = userEvent.setup();

    expect(await screen.findByRole('heading', { level: 1, name: 'Consultorio Ñandú' })).toBeInTheDocument();
    expect(screen.getByText('consultorio-nandu.entreturno.com.ar')).toBeInTheDocument();
    expect(screen.getByText('Sala Azul')).toBeInTheDocument();
    expect(screen.getByText(/Las fotos de los boxes no pasan solas/)).toBeInTheDocument();
    expect(screen.queryByText(/Tu logo/)).not.toBeInTheDocument();
    await waitFor(() => expect(router.state.location.hash).toBe('')); // sus datos no quedan en la dirección
    expect(screen.getAllByRole('textbox')).toEqual([screen.getByLabelText('Mail')]);
    expect(screen.getByLabelText('Mail')).toHaveValue('marina@ejemplo.com');
    expect(document.documentElement).toHaveClass('con-marca', 'letra-clasica');

    await user.type(screen.getByLabelText('Creá una contraseña'), 'una-clave-larga');
    await user.type(screen.getByLabelText('Repetí la contraseña'), 'otra');
    await user.click(screen.getByRole('button', { name: 'Empezar prueba gratis' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Las dos contraseñas tienen que ser iguales.');
    expect(sent).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Repetí la contraseña'));
    await user.type(screen.getByLabelText('Repetí la contraseña'), 'una-clave-larga');
    await user.click(screen.getByRole('button', { name: 'Empezar prueba gratis' }));
    await waitFor(() => expect(leavePage).toHaveBeenCalledTimes(1));
    expect(sent.mock.calls[0][0]).toMatchObject({
      slug: 'consultorio-nandu',
      exact: true,
      business: 'Consultorio Ñandú',
      phone: '11 5555-1234',
      email: 'marina@ejemplo.com',
      password: 'una-clave-larga',
      setup: ARMED.setup,
    });
    expect(sent.mock.calls[0][0]).not.toHaveProperty('repeatPassword');
    expect(sessionStorage).toHaveLength(0);
  });

  it('la foto que subió ocupa el lado izquierdo; si no es una foto, queda el color', async () => {
    mockApi(free);
    const cover = 'data:image/jpeg;base64,/9j/4AAQ';
    const withCover = (c) => `/alta#armado=${encode({ ...ARMED, setup: { ...ARMED.setup, cover: c } })}`;
    const { container, unmount } = renderApp(withCover(cover));
    await screen.findByLabelText('Creá una contraseña');
    expect(container.querySelector('.auth-hero.con-foto img')).toHaveAttribute('src', cover);
    expect(container.querySelector('.auth-hero')).toHaveTextContent(/^$/); // la foto va sola
    unmount();
    const other = renderApp(withCover('https://ejemplo.com/x.jpg'));
    await screen.findByLabelText('Creá una contraseña');
    expect(other.container.querySelector('.auth-hero img')).toBeNull();
    expect(other.container.querySelector('.auth-hero')).toHaveTextContent('Así arranca tu página');
  });

  it('si la dirección está ocupada, lo dice y ofrece una parecida', async () => {
    mockApi({
      ...free,
      'GET /signup/address': (_b, query) =>
        query.get('slug') === 'consultorio-nandu'
          ? [200, { free: false, message: 'Ya es de otro.', similar: 'consultorio-nandu-2' }]
          : [200, { free: true }],
    });
    renderApp(`/alta#armado=${encode(ARMED)}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Usar consultorio-nandu-2' }));
    expect(screen.getByLabelText('Dirección de tu página')).toHaveValue('consultorio-nandu-2');
    expect(await screen.findByText('Está libre.')).toBeInTheDocument();
  });

  it('sin haber armado nada, pide los datos y la dirección sale del nombre', async () => {
    mockApi(free);
    renderApp('/alta');
    await userEvent.type(await screen.findByLabelText('Nombre del consultorio'), 'Espacio Güemes ');
    expect(screen.getByLabelText('Dirección de tu página')).toHaveValue('espacio-guemes-');
    expect(screen.getByLabelText('Tu nombre')).toBeInTheDocument();
    expect(screen.getByLabelText('Teléfono')).toBeInTheDocument();
  });

  it('un link cortado no rompe nada', async () => {
    mockApi(free);
    renderApp('/alta#armado=eyJ2Ijox');
    expect(await screen.findByLabelText('Nombre del consultorio')).toBeInTheDocument();
  });

  it('si el mail ya tiene página, lo manda a iniciar sesión, y si vuelve no perdió lo que armó', async () => {
    mockApi({
      ...free,
      'POST /signup/trials': () => [
        409,
        { error: { code: 'YA_TIENE_PAGINA', message: 'Ya hay una página con ese mail.' } },
      ],
    });
    renderApp(`/alta#armado=${encode(ARMED)}`);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Creá una contraseña'), 'una-clave-larga');
    await user.type(screen.getByLabelText('Repetí la contraseña'), 'una-clave-larga');
    await user.click(screen.getByRole('button', { name: 'Empezar prueba gratis' }));
    expect(await screen.findByText('Ya hay una página con ese mail.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('link', { name: 'Iniciar sesión' }).at(-1));
    expect(await screen.findByRole('button', { name: 'Entrar a mi página' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Crear cuenta' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Consultorio Ñandú' })).toBeInTheDocument();
  });
});

describe('iniciar sesión', () => {
  const login = async (pages) => {
    mockApi({ ...free, 'POST /signup/enter': () => pages });
    renderApp('/alta/entrar');
    await userEvent.type(await screen.findByLabelText('Mail'), 'marina@ejemplo.com');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'una-clave-larga');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar a mi página' }));
  };
  const sur = { name: 'Sur', address: 'https://sur.example', url: 'https://sur.example/entrar#a' };

  it('con una sola página, entra directo', async () => {
    await login([200, { pages: [sur] }]);
    await waitFor(() => expect(leavePage).toHaveBeenCalledWith(sur.url));
  });

  it('con varias, pregunta a cuál', async () => {
    await login([200, { pages: [sur, { ...sur, name: 'Norte', address: 'https://norte.example' }] }]);
    expect(await screen.findByRole('link', { name: 'Norte' })).toBeInTheDocument();
    expect(leavePage).not.toHaveBeenCalled();
  });

  it('si está mal, lo dice', async () => {
    await login([
      401,
      { error: { code: 'UNAUTHORIZED', message: 'El mail o la contraseña no son correctos.' } },
    ]);
    expect(await screen.findByRole('alert')).toHaveTextContent('El mail o la contraseña no son correctos.');
  });

  it('manda el link para elegir otra contraseña', async () => {
    const asked = vi.fn(() => [204, null]);
    mockApi({ ...free, 'POST /signup/forgot': asked });
    renderApp('/alta/entrar');
    const forgot = await screen.findByRole('button', { name: '¿Olvidaste tu contraseña?' });
    await userEvent.click(forgot);
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí tu mail');
    await userEvent.type(screen.getByLabelText('Mail'), 'marina@ejemplo.com');
    await userEvent.click(forgot);
    expect(await screen.findByText(/te mandamos un link para elegir otra/)).toHaveTextContent(
      'marina@ejemplo.com',
    );
  });
});

describe('llegar con el pase', () => {
  it('entra al panel y muestra cuánto le queda de prueba', async () => {
    let user = null;
    mockApi({
      'POST /auth/pass': ({ pass }) => {
        user = { id: '1', role: 'admin', status: 'aprobado', name: 'Marina Suárez', email: 'm@ejemplo.com' };
        return pass === 'el-pase' ? [200, { user }] : [401, {}];
      },
      'GET /auth/session': () => [200, { user }],
      'GET /site/plan': () => [
        200,
        { state: 'prueba', until: '2026-12-27', daysLeft: 3, prices: { mensual: 24999, anual: 249990 } },
      ],
    });
    const { router } = renderApp('/entrar#el-pase');
    expect(await screen.findByText(/te quedan 3 días/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/agenda');
  });

  it('si venció, pide la contraseña', async () => {
    mockApi({ 'POST /auth/pass': () => [401, { error: { message: 'Venció' } }] });
    renderApp('/entrar#viejo');
    expect(await screen.findByRole('link', { name: 'Ingresar' })).toHaveAttribute('href', '/ingresar');
  });
});

describe('la dirección y el color', () => {
  it('limpia lo que se escribe', () => {
    expect(cleanAddress('  Ñandú & Cía. ')).toBe('nandu-cia-');
    expect(finalAddress('Consultorio Sur -')).toBe('consultorio-sur');
  });
  it('cualquier color que elija se lee', () => {
    for (const c of ['#FFE600', '#FFFFFF', '#00FFAA', '#7A2E45', '#000000']) {
      expect(contrastWithWhite(readable(c))).toBeGreaterThanOrEqual(4.5);
    }
    expect(readable('#7A2E45')).toBe('#7A2E45');
  });
});
