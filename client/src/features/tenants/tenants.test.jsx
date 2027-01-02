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

  it('rechazar una solicitud también se confirma, y se puede volver sin hacer nada', async () => {
    const fetch = mockApi(
      adminApi({ 'PATCH /users/u3/status': (b) => [200, { user: { ...tenants[2], ...b } }] }),
    );
    renderApp('/admin/profesionales');
    const user = userEvent.setup();
    const row = (await screen.findByText('Paula Herrera')).closest('article');
    await user.click(within(row).getByRole('button', { name: 'Rechazar' }));
    const ask = await screen.findByRole('dialog', { name: '¿Rechazar la solicitud de Paula Herrera?' });
    await user.click(within(ask).getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const sent = () => fetch.mock.calls.filter(([url]) => url.endsWith('/users/u3/status'));
    expect(sent()).toHaveLength(0);
    await user.click(within(row).getByRole('button', { name: 'Rechazar' }));
    await user.click(await screen.findByRole('button', { name: 'Sí, rechazar' }));
    expect(
      await screen.findByText('Se rechazó la cuenta de Paula Herrera. Se le avisó por mail.'),
    ).toBeInTheDocument();
    expect(JSON.parse(sent()[0][1].body)).toEqual({ status: 'rechazado' });
  });

  it('muestra la tabla con reservas activas, suspende y vuelve a habilitar', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /users': () => [200, { users: [{ ...tenants[0], activeReservations: 1 }, tenants[1]] }],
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
    // Le sale un mail: se confirma, y se avisa qué pasa con lo que ya tiene reservado.
    const ask = await screen.findByRole('dialog', { name: '¿Suspender a Laura Gómez?' });
    expect(ask).toHaveTextContent('Tiene una reserva por delante: si está confirmada, sigue en pie.');
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/users/u1/status'))).toBe(false);
    await user.click(within(ask).getByRole('button', { name: 'Sí, suspender' }));
    expect(
      await screen.findByText('Se suspendió la cuenta de Laura Gómez. Se le avisó por mail.'),
    ).toBeInTheDocument();
    const martin = screen.getByRole('button', { name: 'Martín Ruiz' }).closest('tr');
    await user.click(within(martin).getByRole('button', { name: 'Habilitar' }));
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/users/u2/status'));
    expect(JSON.parse(call[1].body)).toEqual({ status: 'aprobado' });
  });

  describe('el precio arreglado', () => {
    async function open(price) {
      let laura = { ...tenants[0], agreedPrice: price };
      const fetch = mockApi(
        adminApi({
          'GET /users': () => [200, { users: [laura, tenants[1]] }],
          'PATCH /users/u1/profile': (b) => [200, { user: (laura = { ...laura, ...b }) }],
        }),
      );
      renderApp('/admin/profesionales');
      const row = within((await screen.findByRole('button', { name: 'Laura Gómez' })).closest('tr'));
      const sent = () =>
        fetch.mock.calls.filter(([, o]) => o.method === 'PATCH').map(([, o]) => JSON.parse(o.body));
      return { row, sent, user: userEvent.setup() };
    }
    const dialog = () => within(screen.getByRole('dialog', { name: 'Precio arreglado con Laura Gómez' }));

    it('se pone desde la lista', async () => {
      const { row, sent, user } = await open(null);
      await user.click(row.getByRole('button', { name: 'Arreglar un precio con Laura Gómez' }));
      await user.click(dialog().getByRole('button', { name: 'Guardar' }));
      expect(dialog().getByRole('alert')).toHaveTextContent('Poné cuánto paga la hora');
      await user.type(dialog().getByLabelText('Precio por hora ($)'), '0');
      await user.click(dialog().getByRole('button', { name: 'Guardar' }));
      expect(sent()).toEqual([]);
      expect(dialog().queryByRole('button', { name: 'Sacar el arreglo' })).toBeNull();
      await user.clear(dialog().getByLabelText('Precio por hora ($)'));
      await user.type(dialog().getByLabelText('Precio por hora ($)'), '5.000');
      await user.click(dialog().getByRole('button', { name: 'Guardar' }));
      expect(
        await screen.findByText('Desde ahora Laura Gómez paga $5.000 la hora en cualquier consultorio.'),
      ).toBeInTheDocument();
      expect(sent()).toEqual([{ agreedPrice: 5000 }]);
      expect(await row.findByText('$5.000')).toBeInTheDocument();
    });

    it('mientras se guarda no se cierra', async () => {
      const { row, user } = await open(100);
      await user.click(row.getByRole('button', { name: 'Cambiar el precio arreglado con Laura Gómez' }));
      const answer = globalThis.fetch;
      let finish;
      const wait = new Promise((done) => (finish = done));
      vi.stubGlobal('fetch', async (...args) => {
        if (args[1]?.method === 'PATCH') await wait;
        return answer(...args);
      });
      await user.click(dialog().getByRole('button', { name: 'Sacar el arreglo' }));
      for (const name of ['Cerrar', 'Cancelar'])
        expect(dialog().getByRole('button', { name })).toBeDisabled();
      await user.keyboard('{Escape}');
      expect(dialog().getByLabelText('Precio por hora ($)')).toBeInTheDocument();
      finish();
      expect(await screen.findByText(/^Se sacó el arreglo/)).toBeInTheDocument();
    });

    it('se saca, y vuelve a pagar lo de siempre', async () => {
      const { row, sent, user } = await open(100);
      expect(row.getByText('$100')).toBeInTheDocument();
      await user.click(row.getByRole('button', { name: 'Cambiar el precio arreglado con Laura Gómez' }));
      expect(dialog().getByLabelText('Precio por hora ($)')).toHaveValue('100');
      await user.click(dialog().getByRole('button', { name: 'Sacar el arreglo' }));
      expect(await screen.findByText(/^Se sacó el arreglo/)).toBeInTheDocument();
      expect(sent()).toEqual([{ agreedPrice: null }]);
      expect(await row.findByRole('button', { name: /^Arreglar un precio/ })).toBeInTheDocument();
    });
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
