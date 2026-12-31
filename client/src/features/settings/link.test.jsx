import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi } from '../../test/admin-fixtures.js';
import { downloadFile } from '../../shared/api/download.js';

vi.mock('../../shared/api/download.js', () => ({ downloadFile: vi.fn().mockResolvedValue(undefined) }));

afterEach(() => vi.unstubAllGlobals());

const branding = { url: 'https://puntoalmagro.entreturno.com.ar', color: '', logo: null, covers: [] };
const open = async () => {
  mockApi(adminApi({ 'GET /public/branding': () => [200, branding] }));
  const user = userEvent.setup();
  renderApp('/admin/ajustes');
  return { user, panel: within(await screen.findByRole('region', { name: 'Tu link' })) };
};

describe('Ajustes → Tu link', () => {
  it('muestra la dirección y la copia', async () => {
    const { user, panel } = await open();
    expect(panel.getByText('.entreturno.com.ar').parentElement).toHaveTextContent(
      'puntoalmagro.entreturno.com.ar',
    );
    await user.click(panel.getByRole('button', { name: 'Copiar el link' }));
    expect(await screen.findByText('Link copiado.')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(branding.url);
  });

  it('«Compartir» abre el del celular; donde no hay, copia el link', async () => {
    const { user, panel } = await open();
    await user.click(panel.getByRole('button', { name: 'Compartir' }));
    expect(await screen.findByText('Link copiado.')).toBeInTheDocument();
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    await user.click(panel.getByRole('button', { name: 'Compartir' }));
    expect(share).toHaveBeenCalledWith({ title: 'Agendá tu espacio en Punto Almagro', url: branding.url });
    delete navigator.share;
  });

  it('el código QR se ve grande y se baja como imagen', async () => {
    const { user, panel } = await open();
    await user.click(panel.getByRole('button', { name: 'Código QR' }));
    const box = within(await screen.findByRole('dialog', { name: 'Código QR' }));
    expect(box.getByRole('img', { name: 'Código QR de puntoalmagro.entreturno.com.ar' })).toHaveAttribute(
      'src',
      '/api/branding/qr.png',
    );
    await user.click(box.getByRole('button', { name: 'Bajar la imagen' }));
    expect(downloadFile).toHaveBeenCalledWith('/branding/qr.png', 'QR - Punto Almagro.png');
  });
});
