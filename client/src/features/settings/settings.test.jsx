import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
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
  it('guarda horarios, precios, días y la descripción de un box', async () => {
    const fetch = mockApi(
      adminApi({
        'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }],
        'PATCH /boxes/b1': (b) => [200, { box: { id: 'b1', name: 'Box 1', ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const price = await screen.findByLabelText('Precio por hora ($)');
    await user.clear(price);
    await user.type(price, '12000');
    await user.click(screen.getByRole('checkbox', { name: 'Sáb' })); // lo saca
    const desc = screen.getAllByLabelText('Qué tiene')[0];
    await user.clear(desc);
    await user.type(desc, 'Camilla nueva.');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toMatchObject({
      pricePerHour: 12000,
      openDays: [1, 2, 3, 4, 5],
      openMin: 480,
      closeMin: 1200,
    });
    expect(patchBody(fetch, '/settings')).not.toHaveProperty('cbu');
    expect(screen.queryByLabelText('CBU o CVU')).not.toBeInTheDocument();
    expect(patchBody(fetch, '/boxes/b1')).toEqual({ desc: 'Camilla nueva.' });
    expect(fetch.mock.calls.some(([url, o]) => o.method === 'PATCH' && url.endsWith('/boxes/b2'))).toBe(
      false,
    );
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

  it('guarda el mínimo para alquilar una máquina y si se puede mover de un box a otro', async () => {
    const fetch = mockApi(adminApi({ 'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const min = await screen.findByRole('combobox', { name: 'Mínimo para alquilar una máquina' });
    expect(min).toHaveValue('1');
    await user.selectOptions(min, '2');
    const moves = screen.getByRole('checkbox', { name: /Una máquina se puede pasar de un box a otro/ });
    expect(moves).toBeChecked();
    await user.click(moves);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toMatchObject({ machineMinHours: 2, machinesMove: false });
  });

  it('pone y saca el precio propio de cada box', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /boxes': () => [200, { boxes: [boxes[0], { ...boxes[1], pricePerHour: 18000 }] }],
        'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }],
        'PATCH /boxes/b1': (b) => [200, { box: { ...boxes[0], ...b } }],
        'PATCH /boxes/b2': (b) => [200, { box: { ...boxes[1], ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const form = (await screen.findByRole('heading', { name: 'Boxes' })).closest('form');
    const [p1, p2] = within(form).getAllByLabelText('Precio por hora');
    expect(p1).toHaveValue('');
    expect(p1).toHaveAttribute('placeholder', 'Según la categoría');
    expect(p2).toHaveValue('18000');
    await user.type(p1, '$ 15.000');
    await user.clear(p2);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/boxes/b1')).toEqual({ pricePerHour: 15000 });
    expect(patchBody(fetch, '/boxes/b2')).toEqual({ pricePerHour: null }); // vuelve al de la categoría
  });

  it('avisa antes de mandar si el precio de un box está mal escrito', async () => {
    const fetch = mockApi(adminApi());
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const form = (await screen.findByRole('heading', { name: 'Boxes' })).closest('form');
    await user.type(within(form).getAllByLabelText('Precio por hora')[0], '15000,50');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Revisá el precio por hora de «Box 1»: un número sin centavos, o vacío para cobrar según la categoría.',
    );
    expect(fetch.mock.calls.some(([, o]) => o.method === 'PATCH')).toBe(false);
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

describe('guía de autorización ARCA', () => {
  const openGuide = async (representativeCuit) => {
    mockApi(adminApi({ 'GET /invoices/arca': () => [200, { mode: 'apagado', representativeCuit }] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    await user.click(await screen.findByText('Cómo autorizar a Entreturno en ARCA (se hace una sola vez)'));
    return user;
  };

  it('muestra el CUIT de Entreturno con guiones y copia solo los números', async () => {
    const user = await openGuide('20123456786');
    expect(await screen.findByText('20-12345678-6')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(await navigator.clipboard.readText()).toBe('20123456786');
  });

  it('sin el certificado en el servidor, dice que se lo pida a Entreturno', async () => {
    await openGuide(null);
    expect(await screen.findByText(/\(pedíselo a Entreturno\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copiar' })).toBeNull();
  });
});
