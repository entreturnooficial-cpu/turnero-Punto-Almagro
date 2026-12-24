import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, boxes, settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const patchBody = (fetch, path) => {
  const call = fetch.mock.calls.find(([url, o]) => o.method === 'PATCH' && url.endsWith(path));
  return call && JSON.parse(call[1].body);
};

describe('ajustes', () => {
  it('guarda horarios, precios y días', async () => {
    const fetch = mockApi(
      adminApi({
        'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const price = await screen.findByLabelText('Precio general por hora ($)');
    await user.clear(price);
    await user.type(price, '12000');
    await user.click(screen.getByRole('checkbox', { name: 'Sáb' })); // lo saca
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toMatchObject({
      pricePerHour: 12000,
      openDays: [1, 2, 3, 4, 5],
      openMin: 480,
      closeMin: 1200,
    });
    expect(patchBody(fetch, '/settings')).not.toHaveProperty('cbu');
    // El aviso de datos personales no se edita: se completa solo con los datos del consultorio
    expect(patchBody(fetch, '/settings')).not.toHaveProperty('privacyText');
    expect(screen.queryByText(/datos personales/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('CBU o CVU')).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([url, o]) => o.method === 'PATCH' && url.includes('/boxes/'))).toBe(false);
  });

  it('abre un feriado y cierra otro día, avisando si ya hay reservas', async () => {
    const fetch = mockApi(adminApi({ 'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const closed = await screen.findByRole('checkbox', { name: /Mar 8\/12 · Inmaculada Concepción/ });
    expect(closed).not.toBeChecked();
    expect(screen.getByText('Hay 2 reservas ese día: siguen en pie.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Navidad/ })); // lo abre

    fireEvent.change(screen.getByLabelText('Cerrar otro día'), { target: { value: '2026-12-07' } });
    await user.click(screen.getByRole('button', { name: 'Agregar' }));
    expect(screen.getByText('Hay 1 reserva ese día: sigue en pie.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toMatchObject({
      openHolidays: ['2026-12-25'],
      closedDates: ['2026-12-07'],
    });
  });

  describe('boxes', () => {
    /** La parte «Boxes», con lo que responde el servidor a cada pedido. */
    async function openBoxes(routes = {}, list = boxes) {
      const fetch = mockApi(adminApi({ 'GET /boxes': () => [200, { boxes: list }], ...routes }));
      renderApp('/admin/ajustes');
      const panel = within(await screen.findByRole('region', { name: 'Boxes' }));
      const card = (name) => within(panel.getByRole('listitem', { name }));
      return { fetch, panel, card, user: userEvent.setup() };
    }
    const sent = (fetch, method, path) =>
      fetch.mock.calls.filter(([url, o]) => o?.method === method && url.endsWith(path));

    it('está todo en una sola parte', async () => {
      const { panel, card } = await openBoxes();
      expect(screen.queryByRole('heading', { name: 'Tus boxes' })).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Fotos de los boxes' })).toBeNull();
      expect(panel.getByRole('button', { name: 'Agregar un box' })).toBeInTheDocument();
      for (const { name } of boxes) {
        expect(card(name).getByLabelText('Subir foto')).toBeInTheDocument();
        expect(card(name).getByLabelText('Nombre')).toHaveValue(name);
        expect(card(name).getByRole('button', { name: `Sacar ${name}` })).toBeInTheDocument();
      }
    });

    it('cada dato se guarda al salir del campo, y el precio se puede sacar', async () => {
      const { fetch, card, user } = await openBoxes(
        {
          'PATCH /boxes/b1': (b) => [200, { box: { ...boxes[0], ...b } }],
          'PATCH /boxes/b2': (b) => [200, { box: { ...boxes[1], ...b } }],
        },
        [boxes[0], { ...boxes[1], pricePerHour: 18000 }],
      );
      const price = card('Box 1').getByLabelText('Precio por hora');
      expect(price).toHaveAttribute('placeholder', 'Según la categoría');
      await user.type(price, '$ 15.000');
      await user.tab();
      expect(await screen.findByText('Guardado.')).toBeInTheDocument();
      expect(patchBody(fetch, '/boxes/b1')).toEqual({ pricePerHour: 15000 });

      expect(card('Box 2').getByLabelText('Precio por hora')).toHaveValue('18000');
      await user.clear(card('Box 2').getByLabelText('Precio por hora'));
      await user.tab();
      await waitFor(() => expect(patchBody(fetch, '/boxes/b2')).toEqual({ pricePerHour: null })); // el de la categoría

      await user.click(card('Box 2').getByLabelText('Nombre')); // entrar y salir sin tocar no guarda
      await user.tab();
      expect(sent(fetch, 'PATCH', '/boxes/b2')).toHaveLength(1);
    });

    it('cobrar según el tipo de profesional se prende ahí mismo, y con eso aparecen las categorías', async () => {
      let on = false;
      const { fetch, panel, card, user } = await openBoxes(
        {
          'GET /settings': () => [200, { settings: { ...settings, priceByCategory: on } }],
          'PATCH /settings': (b) => [
            200,
            { settings: { ...settings, priceByCategory: (on = b.priceByCategory) } },
          ],
        },
        [boxes[0], { ...boxes[1], pricePerHour: 18000 }],
      );
      const option = () =>
        panel.getByRole('switch', { name: /Cobrar distinto según el tipo de profesional/ });
      expect(option()).not.toBeChecked();
      expect(screen.queryByText('Categorías de profesionales')).toBeNull();
      expect(card('Box 1').getByLabelText('Precio por hora').placeholder).toMatch(/^General: \$/);

      await user.click(option());
      expect(await panel.findByRole('heading', { name: 'Categorías de profesionales' })).toBeInTheDocument();
      expect(patchBody(fetch, '/settings')).toEqual({ priceByCategory: true });
      expect(await panel.findByDisplayValue('Médicos')).toBeInTheDocument();
      expect(card('Box 1').getByLabelText('Precio por hora').placeholder).toBe('Según la categoría');
      // Donde el box tiene su precio, la categoría no cuenta: se avisa
      expect(panel.getByRole('note')).toHaveTextContent(/^Hoy todas pagan lo mismo en Box 2, porque tiene/);

      await user.click(option());
      await waitFor(() => expect(panel.queryByText('Categorías de profesionales')).toBeNull());
    });

    it('un dato mal escrito se avisa en ese box, no se guarda y no se borra', async () => {
      const { fetch, card, user } = await openBoxes();
      const price = card('Box 1').getByLabelText('Precio por hora');
      await user.type(price, '15000,50');
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent('Revisá el precio: un número sin centavos');
      expect(price).toHaveValue('15000,50');
      await user.click(card('Box 1').getByLabelText('Qué tiene')); // salir de otro campo no borra el aviso
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent('Revisá el precio');
      await user.clear(price);
      await user.clear(card('Box 1').getByLabelText('Nombre'));
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent('El box tiene que tener un nombre.');
      expect(sent(fetch, 'PATCH', '/boxes/b1')).toHaveLength(0);
    });

    it('agrega un box, saca otro y dice por qué uno con reservas no se desactiva', async () => {
      const why = 'Ese box tiene reservas por delante: cambialas o cancelalas antes de desactivarlo.';
      const { fetch, panel, card, user } = await openBoxes({
        'POST /boxes': (b) => [201, { box: { id: 'b9', active: true, ...b } }],
        'DELETE /boxes/b2': () => [204, null],
        'PATCH /boxes/b1': () => [409, { error: { code: 'CONFLICT', message: why } }],
      });
      await user.click(panel.getByRole('button', { name: 'Agregar un box' }));
      expect(await screen.findByText(/^Agregaste Box/)).toBeInTheDocument();
      await user.click(card('Box 2').getByRole('button', { name: 'Sacar Box 2' }));
      expect(sent(fetch, 'DELETE', '/boxes/b2')).toHaveLength(0); // primero pregunta
      await user.click(await screen.findByRole('button', { name: 'Sacarlo' }));
      expect(await screen.findByText('Sacaste Box 2.')).toBeInTheDocument();
      await user.click(card('Box 1').getByRole('button', { name: 'Desactivar' }));
      expect(await card('Box 1').findByRole('alert')).toHaveTextContent(why);
    });
  });

  it('avisa antes de mandar si la seña no es un porcentaje válido', async () => {
    const fetch = mockApi(adminApi());
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const seña = await screen.findByLabelText('Seña (%)');
    await user.clear(seña);
    await user.type(seña, '150');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetch.mock.calls.some(([, o]) => o.method === 'PATCH')).toBe(false);
  });

  it('muestra el error de la API', async () => {
    mockApi(
      adminApi({
        'PATCH /settings': () => [
          400,
          { error: { message: 'El horario de atención es más corto que un turno.' } },
        ],
      }),
    );
    renderApp('/admin/ajustes');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El horario de atención es más corto que un turno.',
    );
  });
});

describe('facturación y conexión con ARCA', () => {
  const FULL = { cuit: '20123456786', pointOfSale: 2, businessName: 'Ana Pérez', address: 'Calle 123' };
  const open = async (billing, { arca = {}, ...extra } = {}) => {
    let saved = { ...settings, billing };
    const fetch = mockApi(
      adminApi({
        'GET /settings': () => [200, { settings: saved }],
        'PATCH /settings': (b) => {
          saved = { ...saved, billing: { ...saved.billing, ...b.billing } };
          return [200, { settings: saved }];
        },
        'GET /invoices/arca': () => [200, { mode: 'real', representativeCuit: '20123456786', ...arca }],
        ...extra,
      }),
    );
    renderApp('/admin/ajustes');
    await screen.findByRole('heading', { name: 'Conexión con ARCA' });
    return { fetch, user: userEvent.setup() };
  };

  it('guarda cada dato solo, sin tocar los demás', async () => {
    const { fetch, user } = await open({ ...FULL, cuit: '', pointOfSale: null });
    expect(screen.getByRole('button', { name: 'Probar la conexión' })).toBeDisabled();
    expect(screen.getByText('Primero cargá tus cuatro datos, arriba.')).toBeInTheDocument();
    const bodies = () =>
      fetch.mock.calls.filter(([, o]) => o.method === 'PATCH').map(([, o]) => JSON.parse(o.body));

    await user.type(screen.getByLabelText('CUIT'), '20-12345678-6{Enter}');
    await waitFor(() => expect(bodies()).toEqual([{ billing: { cuit: '20123456786' } }]));
    expect(screen.getByLabelText('CUIT')).toHaveValue('20-12345678-6');
    await user.type(screen.getByLabelText('Punto de venta'), '2');
    await user.tab();
    await user.click(screen.getByRole('radio', { name: 'Exento' }));
    await waitFor(() =>
      expect(bodies().slice(1)).toEqual([
        { billing: { pointOfSale: 2 } },
        { billing: { condition: 'exento' } },
      ]),
    );
    expect(await screen.findByRole('button', { name: 'Probar la conexión' })).toBeEnabled();
  });

  it('copia la CUIT de Entreturno, o avisa que todavía no está', async () => {
    const { user } = await open(FULL);
    await user.click(await screen.findByRole('button', { name: '20-12345678-6' }));
    expect(await navigator.clipboard.readText()).toBe('20123456786');
  });

  it('sin el certificado en el servidor, no ofrece copiar ni probar', async () => {
    await open(FULL, { arca: { mode: 'apagado', representativeCuit: null } });
    expect(await screen.findByText(/La CUIT de Entreturno va a aparecer acá/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Probar la conexión' })).toBeDisabled();
  });

  it('si la prueba falla dice por qué, y conectada lo muestra en verde', async () => {
    const failing = () => [200, { ok: false, mode: 'real', error: { mensaje: 'Falta la autorización.' } }];
    const { user } = await open(FULL, { 'POST /invoices/test': failing });
    await user.click(await screen.findByRole('button', { name: 'Probar la conexión' }));
    expect(await screen.findByText('Falta la autorización.')).toBeInTheDocument();
    cleanup();
    await open({ ...FULL, testedAt: '2026-12-01T15:00:00.000Z' });
    expect(screen.getByText('Conectada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Probarla de nuevo' })).toBeInTheDocument();
    expect(screen.queryByText('Creá un punto de venta')).toBeNull();
  });
});
