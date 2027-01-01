import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
  it('guarda horarios y días, sin un precio general', async () => {
    const fetch = mockApi(
      adminApi({
        'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const form = (await screen.findByRole('heading', { name: 'Seña' })).closest('form');
    expect(within(form).queryByLabelText(/Precio por hora/)).not.toBeInTheDocument(); // cada consultorio tiene el suyo
    await user.click(screen.getByRole('checkbox', { name: 'Sáb' })); // lo saca
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    // Solo lo que cambió: si mandara todo, pisaría lo que se haya tocado en otra pestaña.
    expect(patchBody(fetch, '/settings')).toEqual({ openDays: [1, 2, 3, 4, 5] });
    expect(screen.queryByLabelText('CBU o CVU')).not.toBeInTheDocument();
  });

  it('sin la hora en que abre o cierra no guarda, y cerrar a las 00:00 es a la medianoche', async () => {
    const patches = [];
    mockApi(
      adminApi({
        'PATCH /settings': (b) => {
          patches.push(b);
          return [200, { settings: { ...settings, ...b } }];
        },
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const save = async () => user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.change(await screen.findByLabelText('Abre'), { target: { value: '' } });
    await save();
    expect(screen.getByText('Completá a qué hora abre y a qué hora cierra.')).toBeInTheDocument();
    expect(patches).toHaveLength(0); // antes se guardaba que abría a las 00:00
    fireEvent.change(screen.getByLabelText('Abre'), { target: { value: '08:00' } });
    fireEvent.change(screen.getByLabelText('Cierra'), { target: { value: '00:00' } });
    await save();
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ closeMin: 1440 });
  });

  it('guarda el mínimo para alquilar una máquina y si se mueve de un consultorio a otro', async () => {
    const fetch = mockApi(adminApi({ 'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const min = await screen.findByLabelText('Mínimo para alquilar un equipo');
    expect(min).toHaveValue('1');
    await user.selectOptions(min, '2');
    const moves = screen.getByRole('checkbox', { name: /Un equipo se puede pasar de un consultorio a otro/ });
    expect(moves).toBeChecked();
    await user.click(moves);
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toMatchObject({ machineMinHours: 2, machinesMove: false });
  });

  it('elige desde cuántos turnos se puede dejar seña, o nunca', async () => {
    const fetch = mockApi(adminApi({ 'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }] }));
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const when = await screen.findByLabelText('¿Cuándo se puede dejar seña?');
    expect(when).toHaveDisplayValue('Siempre'); // si nunca lo eligió, como hasta ahora
    await user.selectOptions(when, 'Desde 4 turnos juntos (4 semanas)');
    expect(screen.getByText(/Quien reserva 4 turnos o más juntos/)).toBeInTheDocument();
    expect(screen.queryByText(/Ahora está en «Ninguno»/)).not.toBeInTheDocument();
    const balances = screen.getByLabelText('Turnos con saldo pendiente');
    await user.selectOptions(balances, '0'); // no podría reservar nada más: se avisa
    expect(screen.getByText(/Ahora está en «Ninguno»/)).toBeInTheDocument();
    await user.selectOptions(balances, '1');
    expect(screen.queryByText(/Ahora está en «Ninguno»/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Seña solo hasta/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toMatchObject({ depositFrom: 4 });
    expect(patchBody(fetch, '/settings')).not.toHaveProperty('depositCap');

    await user.clear(screen.getByLabelText('Seña (%)'));
    await user.selectOptions(when, 'Nunca: se paga el total'); // el porcentaje ya no se ve: vacío, no molesta
    expect(screen.queryByLabelText('Seña (%)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() =>
      expect(
        JSON.parse(fetch.mock.calls.filter(([, o]) => o.method === 'PATCH').at(-1)[1].body),
      ).toMatchObject({
        depositFrom: null,
      }),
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

  describe('boxes', () => {
    /** La parte «Boxes», con lo que responde el servidor a cada pedido. */
    async function openBoxes(routes = {}, list = boxes) {
      const fetch = mockApi(adminApi({ 'GET /boxes': () => [200, { boxes: list }], ...routes }));
      renderApp('/admin/ajustes');
      const panel = within(await screen.findByRole('region', { name: 'Consultorios' }));
      const card = (name) => within(panel.getByRole('listitem', { name }));
      return { fetch, panel, card, user: userEvent.setup() };
    }
    const sent = (fetch, method, path) =>
      fetch.mock.calls.filter(([url, o]) => o?.method === method && url.endsWith(path));

    it('está todo en una sola parte', async () => {
      const { panel, card } = await openBoxes();
      expect(screen.queryByRole('heading', { name: 'Tus boxes' })).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Fotos de los consultorios' })).toBeNull();
      expect(panel.getByRole('button', { name: 'Agregar un consultorio' })).toBeInTheDocument();
      for (const { name } of boxes) {
        expect(card(name).getByLabelText('Subir fotos')).toBeInTheDocument();
        expect(card(name).getByLabelText('Nombre')).toHaveValue(name);
        expect(card(name).getByRole('button', { name: `Sacar ${name}` })).toBeInTheDocument();
      }
    });

    it('cada consultorio tiene su precio, y cada dato se guarda al salir del campo', async () => {
      const { fetch, card, user } = await openBoxes(
        {
          'PATCH /boxes/b1': (b) => [200, { box: { ...boxes[0], ...b } }],
          'PATCH /boxes/b2': (b) => [200, { box: { ...boxes[1], ...b } }],
        },
        [boxes[0], { ...boxes[1], pricePerHour: 18000 }],
      );
      const price = card('Box 1').getByLabelText('Precio por hora ($)');
      expect(price).toHaveValue('10000'); // todavía no se lo puso: se ve el que se cobra
      await user.clear(price);
      await user.type(price, '$ 15.000');
      await user.tab();
      expect(await screen.findByText('Guardado: $15.000 la hora.')).toBeInTheDocument();
      expect(patchBody(fetch, '/boxes/b1')).toEqual({ pricePerHour: 15000 });

      expect(card('Box 2').getByLabelText('Precio por hora ($)')).toHaveValue('18000');
      await user.clear(card('Box 2').getByLabelText('Precio por hora ($)'));
      await user.tab();
      expect(card('Box 2').getByRole('alert')).toHaveTextContent('Poné cuánto sale la hora');

      await user.click(card('Box 2').getByLabelText('Nombre')); // entrar y salir sin tocar no guarda
      await user.tab();
      expect(sent(fetch, 'PATCH', '/boxes/b2')).toHaveLength(0);
    });

    it('si vuelve enseguida al precio de antes, también se guarda', async () => {
      const { fetch, card, user } = await openBoxes({
        'PATCH /boxes/b1': (b) => [200, { box: { ...boxes[0], ...b } }],
      });
      const price = card('Box 1').getByLabelText('Precio por hora ($)');
      for (const text of ['15000', '10000']) {
        await user.clear(price);
        await user.type(price, text);
        await user.tab();
      }
      await waitFor(() => expect(sent(fetch, 'PATCH', '/boxes/b1')).toHaveLength(2));
      expect(JSON.parse(sent(fetch, 'PATCH', '/boxes/b1')[1][1].body)).toEqual({ pricePerHour: 10000 });
    });

    it('«Ideal para» se guarda sin lo que ya dice la página', async () => {
      const { fetch, card, user } = await openBoxes({
        'PATCH /boxes/b1': (b) => [200, { box: { ...boxes[0], ...b } }],
      });
      const field = card('Box 1').getByLabelText('Ideal para');
      await user.type(field, 'Ideal para: Consultas y  masajes.{Enter}');
      await waitFor(() => expect(patchBody(fetch, '/boxes/b1')).toEqual({ ideal: 'consultas y masajes' }));
      expect(field).toHaveValue('consultas y masajes');
      await user.clear(field);
      await user.type(field, 'PRP y botox…');
      await user.tab();
      expect(field).toHaveValue('PRP y botox');
    });

    it('un dato mal escrito se avisa en ese consultorio, no se guarda y no se borra', async () => {
      const { fetch, card, user } = await openBoxes();
      const price = card('Box 1').getByLabelText('Precio por hora ($)');
      await user.clear(price);
      await user.type(price, '25.00'); // le falta un cero: no son $25
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent('Poné cuánto sale la hora');
      await user.clear(price);
      await user.type(price, '15000,50');
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent(
        'Poné cuánto sale la hora: un número sin centavos',
      );
      expect(price).toHaveValue('15000,50');
      await user.click(card('Box 1').getByLabelText('Qué tiene')); // salir de otro campo no borra el aviso
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent('Poné cuánto sale la hora');
      await user.clear(price);
      await user.type(price, '10000');
      await user.clear(card('Box 1').getByLabelText('Nombre'));
      await user.tab();
      expect(card('Box 1').getByRole('alert')).toHaveTextContent('El consultorio tiene que tener un nombre.');
      expect(sent(fetch, 'PATCH', '/boxes/b1')).toHaveLength(0);
    });

    it('agrega un consultorio, saca otro y dice por qué uno con reservas no se desactiva', async () => {
      const why = 'Ese consultorio tiene reservas por delante: cambialas o cancelalas antes de desactivarlo.';
      const { fetch, panel, card, user } = await openBoxes({
        'POST /boxes': (b) => [201, { box: { id: 'b9', active: true, ...b } }],
        'DELETE /boxes/b2': () => [204, null],
        'PATCH /boxes/b1': () => [409, { error: { code: 'CONFLICT', message: why } }],
      });
      await user.click(panel.getByRole('button', { name: 'Agregar un consultorio' }));
      expect(
        await screen.findByText('Agregaste Consultorio 3. Ponele su precio y sus fotos, y activalo.'),
      ).toBeInTheDocument();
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
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: 'Sáb' }));
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El horario de atención es más corto que un turno.',
    );
  });

  it('avisa que falta guardar, y pregunta antes de irse a otra sección', async () => {
    mockApi(adminApi());
    const { router } = renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const save = await screen.findByRole('button', { name: 'Guardar cambios' });
    expect(save).toBeDisabled(); // no hay nada para guardar
    expect(screen.queryByText('Tenés cambios sin guardar.')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('¿Cuándo se puede dejar seña?'), '4');
    expect(screen.getByText('Tenés cambios sin guardar.')).toBeInTheDocument();
    expect(save).toBeEnabled();
    await user.click(screen.getAllByRole('link', { name: 'Pagos' })[0]);
    const ask = await screen.findByRole('dialog', { name: '¿Salir sin guardar?' });
    await user.click(within(ask).getByRole('button', { name: 'Seguir acá' }));
    expect(router.state.location.pathname).toBe('/admin/ajustes');
    expect(screen.getByLabelText('¿Cuándo se puede dejar seña?')).toHaveValue('4');
    await user.click(screen.getAllByRole('link', { name: 'Pagos' })[0]);
    await user.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Pagos' })).toBeInTheDocument();
  });

  it('una fecha que se cerró desde el celular no se vuelve a abrir, y de la facturación va solo lo que cambió', async () => {
    const billing = { cuit: '20123456786', businessName: 'Uno', address: 'Calle 1', pointOfSale: 4 };
    let saved = { ...settings, closedDates: ['2026-12-10'], billing };
    const fetch = mockApi(
      adminApi({
        'GET /settings': () => [200, { settings: saved }],
        'PATCH /settings': (b) => [200, { settings: (saved = { ...saved, ...b, billing }) }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const address = await screen.findByLabelText('Domicilio comercial');
    saved = { ...saved, closedDates: ['2026-12-10', '2026-12-16'] }; // mientras tanto, desde el celular
    fireEvent.change(screen.getByLabelText('Cerrar otro día'), { target: { value: '2026-12-21' } });
    await user.type(address, '23');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toEqual({
      closedDates: ['2026-12-10', '2026-12-16', '2026-12-21'],
      billing: { address: 'Calle 123' },
    });
  });

  it('apenas guarda, ya no dice que falta guardar: aunque tarde en volver a pedir los Ajustes', async () => {
    let slow = false;
    mockApi(
      adminApi({
        'GET /settings': () => (slow ? new Promise(() => {}) : [200, { settings }]),
        'PATCH /settings': (b) => [200, { settings: { ...settings, ...b } }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    fireEvent.change(await screen.findByLabelText('Abre'), { target: { value: '09:00' } });
    slow = true;
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(screen.queryByText('Tenés cambios sin guardar.')).not.toBeInTheDocument();
  });

  it('una CUIT con guiones o un espacio de más se guardan, y no queda diciendo que falta guardar', async () => {
    let saved = { ...settings, billing: { cuit: '' } };
    const fetch = mockApi(
      adminApi({
        'GET /settings': () => [200, { settings: saved }],
        'PATCH /settings': (b) => [200, { settings: (saved = { ...saved, ...b }) }],
      }),
    );
    renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const terms = await screen.findByLabelText(/Un punto por línea/);
    await user.type(terms, ' '); // solo un espacio: no es un cambio
    expect(screen.queryByText('Tenés cambios sin guardar.')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('CUIT del consultorio'), '20-12345678-6');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings').billing.cuit).toBe('20123456786');
    await waitFor(() => expect(screen.queryByText('Tenés cambios sin guardar.')).not.toBeInTheDocument());
  });

  it('con el «atrás» del celular también pregunta, y «Salir sin guardar» sale', async () => {
    mockApi(adminApi());
    const { router } = renderApp('/admin/pagos');
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('link', { name: 'Ajustes' }))[0]);
    await user.selectOptions(await screen.findByLabelText('¿Cuándo se puede dejar seña?'), '4');
    await act(() => router.navigate(-1));
    expect(await screen.findByRole('dialog', { name: '¿Salir sin guardar?' })).toBeInTheDocument();
    await act(() => router.navigate(-1)); // otra vez: la pregunta sigue
    await user.click(await screen.findByRole('button', { name: 'Salir sin guardar' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/pagos'));
  });

  it('si se cambió algo en otro lado, lo pone al día y no lo pisa', async () => {
    let saved = { ...settings, cancelDays: 7, depositPct: 30 };
    const fetch = mockApi(
      adminApi({
        'GET /settings': () => [200, { settings: saved }],
        'PATCH /settings': (b) => [200, { settings: (saved = { ...saved, ...b }) }],
      }),
    );
    const { qc } = renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const days = await screen.findByLabelText('Anticipación para devolución total (días)');
    fireEvent.change(days, { target: { value: '5' } });
    saved = { ...saved, depositPct: 50 }; // desde el celular
    await qc.invalidateQueries({ queryKey: ['settings'] });
    await waitFor(() => expect(screen.getByLabelText('Seña (%)')).toHaveValue(50));
    expect(days).toHaveValue(5); // lo que estaba escribiendo sigue
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument();
    expect(patchBody(fetch, '/settings')).toEqual({ cancelDays: 5 });
    await waitFor(() => expect(screen.queryByText('Tenés cambios sin guardar.')).not.toBeInTheDocument());
  });

  it('un espacio de más no es un cambio: si se cambió en otro lado, queda lo nuevo', async () => {
    const billing = {
      cuit: '20123456786',
      businessName: 'Punto Almagro',
      address: 'Calle 1',
      pointOfSale: 3,
    };
    let saved = { ...settings, billing };
    mockApi(adminApi({ 'GET /settings': () => [200, { settings: saved }] }));
    const { qc } = renderApp('/admin/ajustes');
    const user = userEvent.setup();
    const field = (name) => screen.getByLabelText(name);
    await screen.findByLabelText('Domicilio comercial');
    await user.type(field(/^Un punto por línea/), '{Enter}');
    await user.type(field(/^Completá tus datos como responsable/), ' ');
    await user.type(field('Razón social'), ' ');
    await user.type(field('Domicilio comercial'), ' ');
    fireEvent.change(field('CUIT del consultorio'), { target: { value: '20-12345678-6' } });
    expect(screen.queryByText('Tenés cambios sin guardar.')).toBeNull();
    // Desde el celular:
    const cuit = '27123456780';
    saved = {
      ...saved,
      terms: 'Un término nuevo.',
      privacyText: `${settings.privacyText} Con un dato más.`,
      billing: { ...billing, cuit, businessName: 'Otra razón', address: 'Calle 2' },
    };
    await act(() => qc.invalidateQueries({ queryKey: ['settings'] }));
    await waitFor(() => expect(field('Domicilio comercial')).toHaveValue('Calle 2'));
    expect(field('Razón social')).toHaveValue('Otra razón');
    expect(field('CUIT del consultorio')).toHaveValue(cuit);
    expect(field(/^Un punto por línea/)).toHaveValue('Un término nuevo.');
    expect(field(/^Completá tus datos como responsable/)).toHaveValue(saved.privacyText);
    expect(screen.queryByText('Tenés cambios sin guardar.')).toBeNull();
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
