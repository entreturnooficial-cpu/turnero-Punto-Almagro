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
      expect(link).toHaveAttribute('href', '/agenda?como=profesional');
      expect(link).toHaveAttribute('target', '_blank');
    }
  });

  it('la agenda por semana (?vista=semana) no tiene nada que ver: sigue siendo su panel', () => {
    window.history.replaceState(null, '', '/admin/agenda?vista=semana');
    readPreview();
    expect(currentPreview()).toBeNull();
    expect(window.location.search).toBe('?vista=semana');
  });

  it('la pestaña se acuerda, lo dice arriba y cada pedido avisa que es una vista', async () => {
    window.history.replaceState(null, '', '/agenda?como=profesional');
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
    expect(within(bar).getByRole('button', { name: 'Volver a tu panel' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tu cuenta' }));
    expect(screen.queryByRole('button', { name: 'Salir' })).toBeNull(); // saldría de su propia cuenta
    expect(screen.queryByRole('link', { name: 'Verla como profesional' })).toBeNull();
    expect(currentPreview()).toBe('profesional');
  });

  describe('la categoría', () => {
    const CATEGORIES = [
      { id: 'c1', name: 'Médicos' },
      { id: 'c2', name: 'Esteticistas' },
    ];
    async function look(categories, prices) {
      const tenant = { id: 'x', role: 'tenant', status: 'aprobado', name: 'De ejemplo', email: 'p@e.com' };
      mockApi(
        adminApi({
          'GET /auth/session': () => [200, { user: { ...tenant, preview: true } }],
          'GET /public/signup': () => [200, { categories }],
          'GET /boxes': () => [
            200,
            { boxes: prices.map((p, i) => ({ id: `b${i}`, name: `Box ${i + 1}`, pricePerHour: p })) },
          ],
        }),
      );
      renderApp('/mis-reservas');
      return within(await screen.findByRole('complementary', { name: 'Vista previa' }));
    }

    it('con una sola no hay nada para elegir', async () => {
      const bar = await look(CATEGORIES.slice(0, 1), [null]);
      await screen.findByRole('heading', { name: 'Mis reservas' });
      expect(bar.queryByRole('combobox')).toBeNull();
    });

    it('si los consultorios tienen su propio precio, dice por qué no cambia y dónde se arregla', async () => {
      const bar = await look(CATEGORIES, [10000, 12000]);
      expect(await bar.findByText(/cada consultorio tiene su propio precio/)).toBeInTheDocument();
      expect(bar.getByRole('button', { name: 'Cambiarlo en Ajustes' })).toBeInTheDocument();
    });

    it('si es solo en alguno, lo nombra; si es en ninguno, no dice nada', async () => {
      const bar = await look(CATEGORIES, [null, 12000]);
      expect(await bar.findByText(/En Box 2 el precio no cambia: tiene el suyo/)).toBeInTheDocument();
    });
  });
});
