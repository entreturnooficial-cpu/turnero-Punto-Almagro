import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi, tenants } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

const laura = {
  ...tenants[0],
  category: { id: 'c1', name: 'Médicos', pricePerHour: 10000 },
  cuit: '27123456780',
  ivaCondition: 'monotributo',
  debt: 28000,
  overdueDebt: 28000,
};

describe('profesionales: categoría, deuda y datos para facturar', () => {
  it('la lista muestra la categoría y cuánto debe; la ficha cambia la categoría', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /users': () => [200, { users: [laura] }],
        'GET /users/u1/summary': () => [
          200,
          {
            user: laura,
            paid: 12000,
            hours: 4,
            cancelled: 0,
            total: 1,
            upcoming: [],
            debt: 28000,
            category: laura.category,
            consent: { version: 1, createdAt: '2026-11-20T15:00:00Z' },
          },
        ],
        'PATCH /users/u1/profile': (b) => [200, { user: { ...laura, ...b } }],
      }),
    );
    renderApp('/admin/profesionales');
    const user = userEvent.setup();
    const row = (await screen.findByRole('button', { name: 'Laura Gómez' })).closest('tr');
    expect(within(row).getByText('Médicos')).toBeInTheDocument();
    expect(within(row).getByText('$28.000')).toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Laura Gómez' }));
    const card = screen.getByRole('dialog', { name: 'Laura Gómez' });
    expect(await within(card).findByText('27-12345678-0')).toBeInTheDocument();
    expect(within(card).getByText(/Aceptó el aviso \(versión 1\)/)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Cambiar datos' }));
    const form = screen.getByRole('dialog', { name: 'Datos de Laura Gómez' });
    await user.selectOptions(await within(form).findByLabelText(/Categoría/), 'c2');
    await user.type(within(form).getByLabelText('Domicilio fiscal'), 'Calle 123');
    await user.click(within(form).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Se guardaron los datos de Laura Gómez.')).toBeInTheDocument();
    const call = fetch.mock.calls.find(
      ([url, o]) => o.method === 'PATCH' && url.endsWith('/users/u1/profile'),
    );
    expect(JSON.parse(call[1].body)).toEqual({
      category: 'c2',
      cuit: '27-12345678-0',
      ivaCondition: 'monotributo',
      address: 'Calle 123',
    });
  });
});
