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

const NONE = { url: 'https://ejemplo.com', color: '', logo: null, covers: [] };
const LOGO = { version: 'ab12cd34', width: 300, height: 100 };
const file = () => new File(['x'], 'foto.png', { type: 'image/png' });
const COVERS = [
  { id: 'aaaaaaaa', title: 'Recepción' },
  { id: 'bbbbbbbb', title: '' },
];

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

  it('suma varias fotos de la entrada juntas y queda elegida la última', async () => {
    let covers = [];
    const upload = () => {
      covers = [...covers, { id: `0000000${covers.length}`, title: '' }];
      return [200, { ...NONE, covers }];
    };
    const { panel, user } = await open(NONE, { 'POST /branding/covers': upload });
    await user.upload(panel.getByLabelText('Subir fotos'), [file(), file()]);
    expect(await screen.findByText('Fotos guardadas.')).toBeInTheDocument();
    expect(panel.getAllByRole('button', { name: /^Elegir la foto/ })).toHaveLength(2);
    expect(panel.getByRole('button', { name: 'Elegir la foto 2' })).toHaveAttribute('aria-current', 'true');
    expect(panel.getByLabelText('Sumar')).toBeInTheDocument();
  });

  it('a cada foto se le escribe qué se ve, se pone primera y se quita', async () => {
    const [a, b] = COVERS;
    const { fetch, panel, user } = await open(
      { ...NONE, covers: COVERS },
      {
        'PATCH /branding/covers/bbbbbbbb': ({ title }) => [200, { ...NONE, covers: [a, { ...b, title }] }],
        'POST /branding/covers/bbbbbbbb/first': () => [200, { ...NONE, covers: [b, a] }],
        'DELETE /branding/covers/bbbbbbbb': () => [200, { ...NONE, covers: [a] }],
      },
    );
    expect(await panel.findByLabelText('Qué se ve')).toHaveValue('Recepción');
    expect(panel.queryByRole('button', { name: 'Poner primera' })).toBeNull(); // ya es la primera
    await user.click(panel.getByRole('button', { name: 'Elegir la foto 2' }));
    await user.type(panel.getByLabelText('Qué se ve'), 'Sala de espera{Enter}');
    expect(await screen.findByText('Guardado.')).toBeInTheDocument();
    const [, sent] = fetch.mock.calls.find(([, o]) => o.method === 'PATCH');
    expect(JSON.parse(sent.body)).toEqual({ title: 'Sala de espera' });

    await user.click(panel.getByRole('button', { name: 'Poner primera' }));
    expect(await screen.findByText('Ahora es la primera.')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Elegir la foto 1' })).toHaveAttribute('aria-current', 'true');
    await user.click(panel.getByRole('button', { name: 'Quitar esta foto' }));
    expect(await screen.findByText('Se quitó la foto.')).toBeInTheDocument();
    expect(panel.getAllByRole('button', { name: /^Elegir la foto/ })).toHaveLength(1);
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

  it('con fotos de la entrada se ve el lugar, y sigue diciendo que está habilitado; el color pinta toda la página', async () => {
    enter({ covers: COVERS, color: '#1e3a5f' });
    expect(await screen.findByRole('img', { name: 'Recepción' })).toHaveAttribute(
      'src',
      '/api/public/covers/aaaaaaaa',
    );
    expect(screen.getByRole('list', { name: 'Fotos del lugar' }).children).toHaveLength(2);
    expect(
      screen.getByText(/habilitados por el Gobierno de la Ciudad y el Ministerio de Salud/),
    ).toBeInTheDocument();
    expect(document.querySelector('.hero-preview')).toBeNull(); // el dibujo de la agenda va solo sin fotos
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
