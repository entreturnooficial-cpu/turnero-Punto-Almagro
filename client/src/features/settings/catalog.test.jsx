import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

const sent = (fetch, method, path) => {
  const call = fetch.mock.calls.find(([url, o]) => o.method === method && url.endsWith(path));
  return call && JSON.parse(call[1].body);
};

describe('ajustes: categorías, máquinas y reglas', () => {
  it('agrega una categoría con su precio por hora', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /catalog/categories': (b) => [201, { category: { id: 'c9', active: true, ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const panel = (await screen.findByRole('heading', { name: 'Categorías de profesionales' })).closest(
      'section',
    );
    expect(await within(panel).findByDisplayValue('Médicos')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Agregar categoría' }));
    const inputs = within(panel).getAllByLabelText('Nombre');
    await user.type(inputs.at(-1), 'Odontólogos');
    await user.type(within(panel).getAllByLabelText('Precio por hora').at(-1), '12000');
    await user.click(within(panel).getByRole('button', { name: 'Agregar' }));
    expect(await screen.findByText('Listo: se agregó Odontólogos.')).toBeInTheDocument();
    expect(sent(fetch, 'POST', '/catalog/categories')).toEqual({
      name: 'Odontólogos',
      pricePerHour: 12000,
      note: '',
    });
  });

  it('desactiva una máquina', async () => {
    const fetch = mockApi(
      adminApi({
        'PATCH /catalog/machines/m1': (b) => [200, { machine: { id: 'm1', name: 'Radiofrecuencia', ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const panel = (await screen.findByRole('heading', { name: 'Máquinas para alquilar' })).closest('section');
    await user.click(await within(panel).findByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByText('Se guardó Radiofrecuencia.')).toBeInTheDocument();
    expect(sent(fetch, 'PATCH', '/catalog/machines/m1')).toEqual({ active: false });
  });

  it('guarda las reglas de reserva y los datos de facturación', async () => {
    const fetch = mockApi(adminApi({ 'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Plazo para pagar'), '30');
    await user.selectOptions(screen.getByLabelText('Turnos con saldo pendiente'), '0');
    // Con puntos de miles, como se escribe acá: se guarda 300000 (no 300 ni "sin límite").
    await user.type(screen.getByLabelText('Seña solo hasta ($)'), '300.000');
    await user.click(screen.getByRole('checkbox', { name: /La seña no se devuelve nunca/ }));
    await user.type(screen.getByLabelText('CUIT del consultorio'), '20-12345678-6');
    await user.type(screen.getByLabelText('Punto de venta (web services)'), '3');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    const body = sent(fetch, 'PATCH', '/settings');
    expect(body).toMatchObject({
      payWindowMin: 30,
      maxBalances: 0,
      depositCap: 300000,
      depositNonRefundable: true,
      billing: { cuit: '20123456786', pointOfSale: 3 },
    });
    // Ingresos Brutos e inicio de actividades ya no existen: ni se piden ni se mandan.
    expect(screen.queryByLabelText(/Ingresos Brutos/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Inicio de actividades/)).not.toBeInTheDocument();
    expect(body.billing).not.toHaveProperty('grossIncome');
    expect(body.billing).not.toHaveProperty('activityStart');
  });
});
