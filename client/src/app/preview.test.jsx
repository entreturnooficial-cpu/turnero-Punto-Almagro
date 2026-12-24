import { afterEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../test/renderApp.jsx';
import { adminApi } from '../test/admin-fixtures.js';
import { currentPreview, readPreview } from '../shared/preview.js';

afterEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('verla como profesional', () => {
  it('se abre en otra pestaña, desde «Tu cuenta» y desde Ajustes', async () => {
    mockApi(adminApi());
    renderApp('/admin/ajustes');
    const inSettings = await screen.findByRole('link', { name: 'Verla como profesional' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tu cuenta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tu cuenta' });
    const inMenu = within(dialog).getByRole('link', { name: 'Verla como profesional' });
    for (const link of [inSettings, inMenu]) {
      expect(link).toHaveAttribute('href', '/agenda?vista=profesional');
      expect(link).toHaveAttribute('target', '_blank');
    }
  });

  it('la pestaña se acuerda, lo dice arriba y cada pedido avisa que es una vista', async () => {
    window.history.replaceState(null, '', '/agenda?vista=profesional');
    readPreview();
    expect(window.location.search).toBe('');
    const tenant = {
      id: 'x',
      role: 'tenant',
      status: 'aprobado',
      name: 'Profesional de ejemplo',
      email: 'p@e.com',
      preview: true,
    };
    const fetch = mockApi(
      adminApi({
        'GET /auth/session': () => [200, { user: tenant }],
        'GET /public/signup': () => [
          200,
          {
            categories: [
              { id: 'c1', name: 'Médicos' },
              { id: 'c2', name: 'Esteticistas' },
            ],
          },
        ],
      }),
    );
    renderApp('/reglamento');
    const bar = await screen.findByRole('complementary', { name: 'Vista previa' });
    expect(bar).toHaveTextContent('Así la ve un profesional.');
    expect(fetch.mock.calls.every(([, o]) => o.headers['X-Vista'] === 'profesional')).toBe(true);
    expect(screen.queryByRole('link', { name: 'Verla como profesional' })).toBeNull();
    expect(await screen.findByLabelText('Categoría')).toHaveValue('c1');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tu cuenta' }));
    expect(screen.queryByRole('button', { name: 'Salir' })).toBeNull(); // saldría de su propia cuenta
    expect(screen.queryByRole('link', { name: 'Verla como profesional' })).toBeNull();
    expect(currentPreview()).toBe('profesional');
  });
});
