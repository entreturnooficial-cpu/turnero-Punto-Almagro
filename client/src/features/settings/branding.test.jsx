import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi } from '../../test/admin-fixtures.js';
import { App } from '../../app/App.jsx';
import { queryClient } from '../../app/queryClient.js';
import { contrastWithWhite, readable } from '../../shared/branding/theme.js';

vi.mock('../../shared/utils/shrinkPhoto.js', () => ({
  shrinkLogo: async (f) => f,
  shrinkPhoto: async (f) => f,
}));

const NONE = { url: 'https://ejemplo.com', color: '', logo: null, cover: '' };
const LOGO = { version: 'ab12cd34', width: 300, height: 100 };
const file = () => new File(['x'], 'foto.png', { type: 'image/png' });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Ajustes → Cómo se ve tu página', () => {
  async function open(branding = NONE, routes = {}) {
    let now = branding;
    const save = (change) => () => [200, (now = { ...now, ...change })];
    const fetch = mockApi(
      adminApi({
        'GET /public/branding': () => [200, now],
        'PATCH /branding': (b) => save(b)(),
        'POST /branding/logo': save({ logo: LOGO }),
        'DELETE /branding/logo': save({ logo: null }),
        'POST /branding/cover': save({ cover: '99aa88bb' }),
        ...routes,
      }),
    );
    renderApp('/admin/ajustes');
    const panel = within(await screen.findByRole('region', { name: 'Cómo se ve tu página' }));
    return { fetch, panel, user: userEvent.setup() };
  }

  it('sube el logo: queda en la barra de arriba, y al quitarlo vuelve el de siempre', async () => {
    const { panel, user } = await open();
    const bar = () => document.querySelector('.topbar .brand img').getAttribute('src');
    expect(bar()).toBe('/isotipo-punto-almagro.png');
    await user.upload(panel.getByLabelText('Subir logo'), file());
    expect(await screen.findByText('Logo guardado.')).toBeInTheDocument();
    expect(bar()).toBe('/api/public/logo?v=ab12cd34');
    await user.click(panel.getByRole('button', { name: 'Quitar' }));
    expect(await screen.findByText('Volvió el logo de siempre.')).toBeInTheDocument();
    expect(bar()).toBe('/isotipo-punto-almagro.png');
  });

  it('cambia el color y vuelve al de siempre', async () => {
    const { fetch, panel, user } = await open();
    const sent = () =>
      fetch.mock.calls.filter(([, o]) => o.method === 'PATCH').map(([, o]) => JSON.parse(o.body));
    expect(panel.getByRole('button', { name: 'Guardar color' })).toBeDisabled();
    fireEvent.change(panel.getByLabelText('Color de la página'), { target: { value: '#1e3a5f' } });
    await user.click(panel.getByRole('button', { name: 'Guardar color' }));
    expect(await screen.findByText('Color guardado.')).toBeInTheDocument();
    await user.click(await panel.findByRole('button', { name: 'Volver al de siempre' }));
    expect(await screen.findByText('Volvió el color de siempre.')).toBeInTheDocument();
    expect(sent()).toEqual([{ color: '#1e3a5f' }, { color: '' }]);
    expect(panel.getByLabelText('Color de la página')).toHaveValue('#1b6a5f');
  });

  it('si la imagen no sirve, dice por qué', async () => {
    const message = 'El logo tiene que ser JPG o PNG.';
    const { panel, user } = await open(NONE, { 'POST /branding/logo': () => [400, { error: { message } }] });
    await user.upload(panel.getByLabelText('Subir logo'), file());
    expect(await screen.findByText(message)).toBeInTheDocument();
  });
});

describe('la página con lo que eligió', () => {
  afterEach(() => {
    queryClient.clear();
    document.documentElement.className = '';
    window.history.replaceState(null, '', '/');
  });
  const enter = (branding) => {
    mockApi({
      'GET /auth/session': () => [200, { user: null }],
      'GET /public/branding': () => [200, { ...NONE, ...branding }],
    });
    window.history.replaceState(null, '', '/ingresar');
    render(<App />);
  };

  it('con foto de entrada, va sola; el color pinta toda la página', async () => {
    enter({ cover: '99aa88bb', color: '#1e3a5f' });
    expect(await screen.findByRole('img', { name: 'Punto Almagro' })).toHaveAttribute(
      'src',
      '/api/public/cover?v=99aa88bb',
    );
    expect(screen.queryByText('Tu lugar para atender, cómodo y habilitado.')).toBeNull();
    await waitFor(() => expect(document.documentElement).toHaveClass('con-marca'));
  });

  it('sin nada propio, queda como siempre', async () => {
    enter({});
    const logo = await screen.findByRole('img', { name: 'Punto Almagro · Consultorios y gabinetes' });
    expect(logo).toHaveAttribute('src', '/logo-punto-almagro.png');
    expect(screen.getByText('Tu lugar para atender, cómodo y habilitado.')).toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass('con-marca');
  });

  it('un color muy claro se oscurece hasta que se lea', () => {
    expect(contrastWithWhite(readable('#ffee00'))).toBeGreaterThanOrEqual(4.6);
    expect(readable('#1b6a5f')).toBe('#1b6a5f');
  });
});
