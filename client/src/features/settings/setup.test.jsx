import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { setupOf } from './utils/setup.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const ON = {
  mode: 'oauth',
  canConnect: true,
  canCharge: true,
  status: 'conectada',
  account: { name: 'Yanina' },
};
const OFF = { ...ON, canCharge: false, status: 'sin_conectar', account: null };
const box = (id, name, more) => ({
  id,
  name,
  active: true,
  pricePerHour: 20000,
  desc: 'Tiene camilla.',
  ideal: 'masajes',
  photos: ['ab12cd34'],
  ...more,
});
const FULL = {
  settings: {
    ...settings,
    whatsapp: '11 0000-0000',
    contactEmail: 'yani@ejemplo.com',
    billing: { cuit: '20123456786', businessName: 'Yani', address: 'Calle 1', pointOfSale: 4 },
  },
  boxes: [box('b1', 'Consultorio'), box('b2', 'Gabinete')],
  mp: ON,
};
const labels = (change) => setupOf({ ...FULL, ...change }).missing.map((x) => x.label);

describe('qué le falta a la página', () => {
  it('nada, si está todo', () => {
    expect(setupOf(FULL)).toEqual({
      missing: [],
      done: [
        'Mercado Pago',
        'los precios',
        'las fotos',
        'qué tiene cada consultorio',
        'para qué es ideal',
        'tu contacto',
        'el aviso de datos personales',
        'los datos para facturar',
      ],
    });
  });

  it('recién creada: todo, con lo que no deja reservar adelante', () => {
    const bare = { pricePerHour: null, desc: '', ideal: '', photos: [] };
    expect(
      labels({
        settings: {
          ...settings,
          privacyText: 'Responsable: [nombre y apellido de la responsable], con domicilio en [domicilio].',
        },
        boxes: [box('b1', 'Consultorio', bare), box('b2', 'Gabinete', bare)],
        mp: OFF,
      }),
    ).toEqual([
      'Conectar tu Mercado Pago',
      'Poner el precio de cada consultorio',
      'Subir fotos de cada consultorio',
      'Contar qué tiene cada consultorio',
      'Decir para qué es ideal cada consultorio',
      'Cargar tu WhatsApp y tu mail',
      'Completar el aviso de datos personales',
      'Cargar tus datos para facturar',
    ]);
  });

  it('nombra los consultorios a los que les falta, sin contar los desactivados', () => {
    const boxes = [
      box('b1', 'Consultorio', { pricePerHour: null }),
      box('b2', 'Gabinete', { photos: [], ideal: ' ' }),
      box('b3', 'Oficina', { active: false, pricePerHour: null, desc: '' }),
    ];
    const { missing } = setupOf({ ...FULL, boxes });
    expect(missing.map((x) => [x.label, x.at])).toEqual([
      ['Poner el precio de Consultorio', '#box-b1 [name="pricePerHour"]'],
      ['Subir fotos de Gabinete', '#box-b2 input[type="file"]'],
      ['Decir para qué es ideal Gabinete', '#box-b2 [name="ideal"]'],
    ]);
    expect(missing[0].why).toBe('Ahora cobra $10.000 la hora, el precio general.');
    const one = [box('b1', 'Consultorio', { desc: '' })];
    expect(labels({ boxes: one })).toEqual(['Contar qué tiene Consultorio']);
  });

  it('sin ningún consultorio activo nadie puede reservar', () => {
    const off = [box('b1', 'Consultorio', { active: false, photos: [] })];
    const { missing } = setupOf({ ...FULL, boxes: off });
    expect(missing).toEqual([
      expect.objectContaining({
        label: 'Activar un consultorio',
        must: true,
        at: '#box-b1 .box-card-foot button',
      }),
    ]);
    expect(labels({ boxes: [] })).toEqual(['Agregar un consultorio']);
  });

  it('de Mercado Pago dice lo que pasa, y si no se sabe no lo nombra', () => {
    expect(labels({ mp: { ...OFF, status: 'caida' } })).toEqual(['Volver a conectar tu Mercado Pago']);
    for (const mp of [undefined, { ...OFF, canCharge: true, mode: 'token_servidor' }]) {
      expect(labels({ mp })).toEqual([]);
      expect(setupOf({ ...FULL, mp }).done).not.toContain('Mercado Pago');
    }
  });

  it('del aviso de datos personales faltan solo los tres que trae para completar', () => {
    const missing = (privacyText) => labels({ settings: { ...FULL.settings, privacyText } });
    const text = (name, home, mail) => `Responsable: ${name}, con domicilio en ${home} y mail ${mail}.`;
    const all = ['[nombre y apellido de la responsable]', '[domicilio]', '[mail de contacto]'];
    expect(missing(text(...all))).toEqual(['Completar el aviso de datos personales']);
    expect(missing(text('Yani', 'Calle 1', all[2]))).toEqual(['Completar el aviso de datos personales']);
    expect(missing(text('[Yani]', '[Calle 1]', '[yani@ejemplo.com]'))).toEqual([]); // los puso adentro de los corchetes
    expect(missing('[1] Actualizado en enero.')).toEqual([]);
  });

  it('del contacto y de la facturación, solo lo que falta', () => {
    const only = (change) => {
      const [x] = setupOf({ ...FULL, settings: { ...FULL.settings, ...change } }).missing;
      return [x.label, x.at];
    };
    expect(only({ whatsapp: '' })).toEqual(['Cargar tu WhatsApp', '#set-whatsapp']);
    expect(only({ contactEmail: '' })).toEqual(['Cargar tu mail', '#set-mail']);
    const billing = { ...FULL.settings.billing, address: '', pointOfSale: null };
    expect(only({ billing })).toEqual(['Cargar tus datos para facturar', '[name="billingPos"]']);
  });
});

/** Ajustes con lo que se pida distinto de FULL. set(cambio): cambia lo que contesta el servidor. */
async function open(change = {}) {
  let now = { ...FULL, ...change };
  const sent = [];
  const routes = {};
  for (const id of ['b1', 'b2'])
    routes[`PATCH /boxes/${id}`] = (b) => {
      sent.push([id, b]);
      now = { ...now, boxes: now.boxes.map((x) => (x.id === id ? { ...x, ...b } : x)) };
      return [200, { box: now.boxes.find((x) => x.id === id) }];
    };
  mockApi(
    adminApi({
      'GET /settings': () => [200, { settings: now.settings }],
      'GET /boxes': () => [200, { boxes: now.boxes }],
      'GET /payments/mp/account': () => (now.mp ? [200, now.mp] : [500, { error: { message: 'No anda' } }]),
      ...routes,
    }),
  );
  const page = renderApp('/admin/ajustes');
  await screen.findByRole('heading', { name: 'Seña' });
  return { ...page, sent, user: userEvent.setup(), set: (x) => (now = { ...now, ...x }) };
}
const list = () => screen.queryByRole('region', { name: /para dejar lista tu página$/ });

describe('la lista, arriba de Ajustes', () => {
  it('lo que frena las reservas va primero y no se puede ocultar; el botón lleva al lugar', async () => {
    const { user } = await open({ mp: OFF, boxes: [box('b1', 'Consultorio', { ideal: '' })] });
    const t = within(
      await screen.findByRole('region', { name: 'Te faltan 2 cosas para dejar lista tu página' }),
    );
    expect(t.getAllByRole('listitem').map((li) => within(li).getByRole('button').ariaLabel)).toEqual([
      'Conectar: Conectar tu Mercado Pago',
      'Completar: Decir para qué es ideal Consultorio',
    ]);
    expect(t.getByText('Sin esto nadie puede reservar.')).toBeInTheDocument();
    expect(t.getByText(/^Ya está: los precios, las fotos,/)).toBeInTheDocument();
    expect(t.queryByText(/Nada de esto frena/)).not.toBeInTheDocument();
    expect(t.queryByRole('button', { name: 'Ocultar esta lista' })).not.toBeInTheDocument();
    await user.click(t.getByRole('button', { name: /ideal/ }));
    expect(screen.getByLabelText('Ideal para')).toHaveFocus();
    await user.click(t.getByRole('button', { name: /^Conectar/ }));
    expect(screen.getByRole('button', { name: 'Conectar mi Mercado Pago' })).toHaveFocus();
  });

  it('se va sola cuando se completa: el precio general, al confirmarlo, queda como propio', async () => {
    const { user, sent } = await open({ boxes: [box('b1', 'Consultorio', { pricePerHour: null })] });
    await user.click(
      await screen.findByRole('button', { name: 'Completar: Poner el precio de Consultorio' }),
    );
    expect(screen.getByLabelText('Precio por hora ($)')).toHaveFocus();
    await user.tab(); // está bien así
    expect(await screen.findByText('Guardado: $10.000 la hora.')).toBeInTheDocument();
    expect(sent).toEqual([['b1', { pricePerHour: 10000 }]]);
    await waitFor(() => expect(list()).toBeNull());
    await user.click(screen.getByLabelText('Precio por hora ($)'));
    await user.tab();
    expect(sent).toHaveLength(1); // ya es el suyo
  });

  it('con todo listo, o sin saber cómo está Mercado Pago, no promete de más', async () => {
    const ready = await open();
    await waitFor(() => expect(screen.getByText('Conectada')).toBeInTheDocument());
    expect(list()).toBeNull();
    ready.unmount();
    await open({ mp: null, settings: { ...FULL.settings, whatsapp: '' } });
    expect(await screen.findByRole('button', { name: 'Completar: Cargar tu WhatsApp' })).toBeInTheDocument();
    expect(within(list()).queryByText(/Nada de esto frena/)).not.toBeInTheDocument();
  });

  it('después de completar uno, el mismo botón lleva al consultorio que sigue', async () => {
    const boxes = [
      box('b1', 'Consultorio', { pricePerHour: null }),
      box('b2', 'Gabinete', { pricePerHour: null }),
    ];
    const { user, sent } = await open({ boxes });
    const complete = () => user.click(screen.getByRole('button', { name: /^Completar: Poner el precio/ }));
    await screen.findByRole('button', { name: /^Completar: Poner el precio/ });
    const [first, second] = screen.getAllByLabelText('Precio por hora ($)');
    await complete();
    expect(first).toHaveFocus();
    await user.clear(first);
    await user.type(first, '21000');
    await complete(); // sin salir antes del campo: recién ahora se guarda
    expect(second).toHaveFocus();
    await waitFor(() => expect(sent).toEqual([['b1', { pricePerHour: 21000 }]]));
  });

  it('si no se sabe cómo está Mercado Pago, no desaparece cada vez que se vuelve a preguntar', async () => {
    const { qc } = await open({ mp: null, settings: { ...FULL.settings, whatsapp: '' } });
    await screen.findByRole('button', { name: 'Completar: Cargar tu WhatsApp' });
    await act(async () => {
      qc.invalidateQueries();
    });
    expect(list()).not.toBeNull();
  });

  it('con la cuenta conectada pero sin poder cobrar, lleva a cambiarla', async () => {
    const { user } = await open({ mp: { ...ON, canCharge: false } });
    await user.click(await screen.findByRole('button', { name: 'Conectar: Conectar tu Mercado Pago' }));
    expect(screen.getByRole('button', { name: 'Cambiar de cuenta' })).toHaveFocus();
  });

  it('mientras baja, el segundo toque de un doble clic no cae en otra cosa', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    try {
      const { user, sent } = await open({
        mp: OFF,
        boxes: [box('b1', 'Consultorio', { pricePerHour: null })],
      });
      await user.click(
        await screen.findByRole('button', { name: 'Completar: Poner el precio de Consultorio' }),
      );
      const price = screen.getByLabelText('Precio por hora ($)');
      const add = screen.getByRole('button', { name: 'Agregar un consultorio' });
      expect(price).toHaveFocus();
      await user.click(add);
      expect(price).toHaveFocus(); // si lo perdía, daba el precio general por confirmado
      expect(sent).toEqual([]);
      await new Promise((done) => setTimeout(done, 850));
      await user.click(screen.getByLabelText('Qué tiene'));
      await waitFor(() => expect(sent).toEqual([['b1', { pricePerHour: 10000 }]]));
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it('se puede ocultar y deshacer; si después falta otra cosa, vuelve solo con esa', async () => {
    const first = await open({ settings: { ...FULL.settings, whatsapp: '' } });
    expect(await screen.findByText(/^Nada de esto frena las reservas\./)).toBeInTheDocument();
    await first.user.click(screen.getByRole('button', { name: 'Ocultar esta lista' }));
    expect(list()).toBeNull();
    await first.user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(list()).not.toBeNull();
    await first.user.click(screen.getByRole('button', { name: 'Ocultar esta lista' }));
    first.unmount();

    const again = await open({ settings: { ...FULL.settings, whatsapp: '' } });
    await waitFor(() => expect(screen.getByText('Conectada')).toBeInTheDocument());
    expect(list()).toBeNull(); // se acuerda
    again.unmount();
    await open({
      settings: { ...FULL.settings, whatsapp: '' },
      boxes: [box('b1', 'Consultorio', { photos: [] })],
      mp: OFF,
    });
    const t = within(
      await screen.findByRole('region', { name: 'Te faltan 2 cosas para dejar lista tu página' }),
    );
    expect(t.getByText('Conectar tu Mercado Pago')).toBeInTheDocument();
    expect(t.getByText('Subir fotos de Consultorio')).toBeInTheDocument();
  });

  it('después de ocultarla, un consultorio nuevo al que le falta lo mismo la hace volver', async () => {
    const old = box('b1', 'Consultorio', { photos: [] });
    const first = await open({ boxes: [old] });
    await first.user.click(await screen.findByRole('button', { name: 'Ocultar esta lista' }));
    first.unmount();
    const same = await open({ boxes: [old] });
    await waitFor(() => expect(screen.getByText('Conectada')).toBeInTheDocument());
    expect(list()).toBeNull();
    same.unmount();
    await open({ boxes: [old, box('b2', 'Gabinete', { photos: [] })] });
    expect(
      await screen.findByRole('button', { name: 'Completar: Subir fotos de cada consultorio' }),
    ).toBeInTheDocument();
  });
});
