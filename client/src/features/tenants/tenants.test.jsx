import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi, detail, tenants } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('profesionales', () => {
  it('la dirección vieja /admin/inquilinos lleva a Profesionales', async () => {
    mockApi(adminApi());
    renderApp('/admin/inquilinos');
    expect(await screen.findByRole('heading', { name: 'Profesionales', level: 1 })).toBeInTheDocument();
  });

  it('aprueba una solicitud nueva', async () => {
    const fetch = mockApi(
      adminApi({ 'PATCH /users/u3/status': (b) => [200, { user: { ...tenants[2], ...b } }] }),
    );
    renderApp('/admin/profesionales');
    const user = userEvent.setup();
    const row = (await screen.findByText('Paula Herrera')).closest('article');
    expect(within(row).getByText(/Kinesióloga · paula@demo.com/)).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Aprobar' }));
    expect(
      await screen.findByText('Se aprobó la cuenta de Paula Herrera. Se le avisó por mail.'),
    ).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/users/u3/status'));
    expect(JSON.parse(call[1].body)).toEqual({ status: 'aprobado' });
  });

  it('el domicilio que trae ARCA al aprobar aparece solo, también en la ficha abierta', async () => {
    const paula = { ...tenants[2], cuit: '20123456786', ivaCondition: 'monotributo', address: '' };
    let current = paula;
    mockApi(
      adminApi({
        'GET /users': () => [200, { users: [tenants[0], current] }],
        'PATCH /users/u3/status': (b) => {
          current = { ...paula, ...b };
          return [200, { user: current }];
        },
        'GET /users/u3/summary': () => [
          200,
          { user: current, paid: 0, hours: 0, cancelled: 0, total: 0, upcoming: [] },
        ],
      }),
    );
    renderApp('/admin/profesionales');
    const user = userEvent.setup();
    const row = (await screen.findByText('Paula Herrera')).closest('article');
    await user.click(within(row).getByRole('button', { name: 'Aprobar' }));
    await user.click(await screen.findByRole('button', { name: 'Paula Herrera' }));
    const card = await screen.findByRole('dialog', { name: 'Paula Herrera' });
    const address = (await within(card).findByText('Domicilio fiscal')).nextElementSibling;
    expect(address).toHaveTextContent('Sin cargar');
    current = { ...current, address: 'Yatay 100, CABA' }; // contestó ARCA
    expect(await within(card).findByText('Yatay 100, CABA', {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('la columna Categoría muestra la de cada una, y una rayita si no tiene', async () => {
    const category = { id: 'c1', name: 'Médicos', pricePerHour: 10000 };
    const users = tenants.map((u) => (u.id === 'u1' ? { ...u, category } : u));
    mockApi(adminApi({ 'GET /users': () => [200, { users }] }));
    renderApp('/admin/profesionales');
    const laura = (await screen.findByRole('button', { name: 'Laura Gómez' })).closest('tr');
    expect(within(laura).getByRole('cell', { name: 'Médicos' })).toBeInTheDocument();
    const martin = screen.getByRole('button', { name: 'Martín Ruiz' }).closest('tr');
    expect(martin.cells[2]).toHaveTextContent('—');
  });

  it('muestra la tabla con reservas activas, suspende y vuelve a habilitar', async () => {
    const fetch = mockApi(
      adminApi({
        'PATCH /users/u1/status': (b) => [200, { user: { ...tenants[0], ...b } }],
        'PATCH /users/u2/status': (b) => [200, { user: { ...tenants[1], ...b } }],
      }),
    );
    renderApp('/admin/profesionales');
    const user = userEvent.setup();
    const laura = (await screen.findByRole('button', { name: 'Laura Gómez' })).closest('tr');
    expect(within(laura).getByRole('cell', { name: '1' })).toBeInTheDocument();
    expect(within(laura).getByText('Aprobado')).toBeInTheDocument();
    await user.click(within(laura).getByRole('button', { name: 'Suspender' }));
    expect(
      await screen.findByText('Se suspendió la cuenta de Laura Gómez. Se le avisó por mail.'),
    ).toBeInTheDocument();
    const martin = screen.getByRole('button', { name: 'Martín Ruiz' }).closest('tr');
    await user.click(within(martin).getByRole('button', { name: 'Habilitar' }));
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/users/u2/status'));
    expect(JSON.parse(call[1].body)).toEqual({ status: 'aprobado' });
  });

  it('la ficha muestra lo abonado, las horas y los próximos turnos', async () => {
    mockApi(
      adminApi({
        'GET /users/u1/summary': () => [
          200,
          {
            user: tenants[0],
            paid: 160000,
            hours: 16,
            cancelled: 1,
            total: 5,
            upcoming: [detail({ id: 'r8', date: '2026-11-26', status: 'confirmada', paid: 40000 })],
          },
        ],
      }),
    );
    renderApp('/admin/profesionales');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Laura Gómez' }));
    const card = screen.getByRole('dialog', { name: 'Laura Gómez' });
    expect(await within(card).findByText('$160.000')).toBeInTheDocument();
    expect(within(card).getByText('16 h')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Jue 26/11 · 8 a 12 h' })).toBeInTheDocument();
  });
});
