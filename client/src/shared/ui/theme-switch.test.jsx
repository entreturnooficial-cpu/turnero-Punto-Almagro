import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { THEME_KEY } from '../utils/theme.js';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

const findSwitch = () => screen.findByRole('switch', { name: 'Modo oscuro' });

describe('interruptor de sol y luna (modo claro / oscuro)', () => {
  it('pasa a modo oscuro y vuelve, y se acuerda de lo elegido', async () => {
    mockApi(adminApi());
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const toggle = await findSwitch();
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
  });

  it('la profesional también lo tiene, y arranca en el modo que eligió antes', async () => {
    localStorage.setItem(THEME_KEY, 'dark');
    mockApi(tenantApi());
    renderApp('/agenda');
    expect(await findSwitch()).toHaveAttribute('aria-checked', 'true');
  });

  it('si nunca se eligió, sigue al celular o la compu', async () => {
    vi.stubGlobal('matchMedia', (query) => ({
      matches: query === '(prefers-color-scheme: dark)',
      addEventListener() {},
      removeEventListener() {},
    }));
    mockApi(adminApi());
    renderApp('/admin/agenda');
    expect(await findSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
