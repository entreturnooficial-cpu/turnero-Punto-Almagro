import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi } from '../../test/admin-fixtures.js';
import { downloadInvoicePdf } from '../invoices/api/invoices.api.js';

vi.mock('../invoices/api/invoices.api.js', async (original) => ({
  ...(await original()),
  downloadInvoicePdf: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(downloadInvoicePdf).mockClear();
});

const site = {
  slug: 'puntoalmagro',
  name: 'Punto Almagro',
  subtitle: '',
  tagline: '',
  accreditation: '',
  brand: '',
};

describe('Ajustes → Tus datos', () => {
  it('baja todos los datos del consultorio en un archivo con su nombre y la fecha', async () => {
    mockApi(adminApi({ 'GET /public/site': () => [200, site] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Bajar los datos' }));
    expect(downloadInvoicePdf).toHaveBeenCalledWith(
      '/settings/export',
      expect.stringMatching(/^datos-puntoalmagro-\d{4}-\d{2}-\d{2}\.json$/),
    );
  });

  it('si no se pudo, lo dice', async () => {
    vi.mocked(downloadInvoicePdf).mockRejectedValueOnce(new Error('Se cortó la conexión.'));
    mockApi(adminApi({ 'GET /public/site': () => [200, site] }));
    renderApp('/admin/ajustes');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Bajar los datos' }));
    expect(
      await screen.findByText('No se pudieron bajar los datos: Se cortó la conexión.'),
    ).toBeInTheDocument();
  });
});
