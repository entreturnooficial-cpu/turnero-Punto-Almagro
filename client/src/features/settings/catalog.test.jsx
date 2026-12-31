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

describe('ajustes: máquinas y reglas', () => {
  it('agrega una máquina con su precio por hora; si está mal escrito, avisa', async () => {
    const fetch = mockApi(
      adminApi({ 'POST /catalog/machines': (b) => [201, { machine: { id: 'm9', active: true, ...b } }] }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const panel = within(
      (await screen.findByRole('heading', { name: 'Equipos para alquilar' })).closest('section'),
    );
    await user.click(panel.getByRole('button', { name: 'Agregar equipo' }));
    await user.type(panel.getAllByLabelText('Nombre').at(-1), 'Láser');
    const price = panel.getAllByLabelText('Precio por hora').at(-1);
    await user.type(price, '40.00');
    await user.click(panel.getByRole('button', { name: 'Agregar' }));
    expect(panel.getByRole('alert')).toHaveTextContent('tiene que ser un número sin centavos');
    expect(sent(fetch, 'POST', '/catalog/machines')).toBeUndefined();
    await user.type(price, '0'); // 40.000
    await user.click(panel.getByRole('button', { name: 'Agregar' }));
    expect(await screen.findByText('Listo: se agregó Láser.')).toBeInTheDocument();
    expect(sent(fetch, 'POST', '/catalog/machines')).toEqual({
      name: 'Láser',
      pricePerHour: 40000,
      desc: '',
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
    const panel = (await screen.findByRole('heading', { name: 'Equipos para alquilar' })).closest('section');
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
    await user.click(screen.getByRole('checkbox', { name: /La seña no se devuelve nunca/ }));
    await user.type(screen.getByLabelText('CUIT del consultorio'), '20-12345678-6');
    await user.type(screen.getByLabelText('Punto de venta (web services)'), '3');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    const body = sent(fetch, 'PATCH', '/settings');
    expect(body).toMatchObject({
      payWindowMin: 30,
      maxBalances: 0,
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
