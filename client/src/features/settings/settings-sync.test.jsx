import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { boxes, machines } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

const sent = (fetch, method, path) =>
  fetch.mock.calls
    .filter(([url, o]) => o?.method === method && url.endsWith(path))
    .map(([, o]) => JSON.parse(o.body));

/** Los consultorios y los equipos como los tiene el servidor: `db` se puede cambiar, como desde el celular. */
async function open(routes = {}) {
  const db = {
    boxes: [{ ...boxes[0], pricePerHour: 25000, ideal: 'consultas' }, boxes[1]],
    machines: [...machines],
  };
  const update = (kind, i) => (b) => {
    db[kind] = db[kind].map((x, at) => (at === i ? { ...x, ...b } : x));
    return [200, { box: db[kind][i], machine: db[kind][i] }];
  };
  const fetch = mockApi(
    adminApi({
      'GET /boxes': () => [200, { boxes: db.boxes }],
      'GET /catalog/machines': () => [200, { machines: db.machines }],
      'PATCH /boxes/b1': update('boxes', 0),
      'PATCH /catalog/machines/m1': update('machines', 0),
      ...routes,
    }),
  );
  const { qc } = renderApp('/admin/ajustes');
  const panel = within(await screen.findByRole('region', { name: 'Consultorios' }));
  const box = within(panel.getByRole('listitem', { name: 'Box 1' }));
  const change = async (kind, patch) => {
    db[kind] = [{ ...db[kind][0], ...patch }, ...db[kind].slice(1)];
  };
  const refetch = () => qc.invalidateQueries();
  return { db, fetch, box, change, refetch, user: userEvent.setup() };
}

describe('Ajustes abierto en dos lados', () => {
  it('pasar por los campos de un consultorio sin cambiarlos no guarda nada', async () => {
    const { db, fetch, box, change, user } = await open();
    await change('boxes', { pricePerHour: 32000, desc: 'Camilla nueva.' }); // desde el celular: acá todavía no llegó
    for (const name of ['Nombre', 'Precio por hora ($)', 'Ideal para', 'Qué tiene'])
      await user.click(box.getByLabelText(name));
    await user.tab();
    expect(sent(fetch, 'PATCH', '/boxes/b1')).toEqual([]);
    expect(db.boxes[0]).toMatchObject({ pricePerHour: 32000, desc: 'Camilla nueva.' });
  });

  it('dejar el precio general como propio no pisa el que le puso recién desde el celular', async () => {
    const { db, fetch, user } = await open();
    const box = within(screen.getByRole('listitem', { name: 'Box 2' })); // este todavía no tiene uno propio
    db.boxes = db.boxes.map((b) => (b.id === 'b2' ? { ...b, pricePerHour: 30000 } : b));
    const price = box.getByLabelText('Precio por hora ($)');
    expect(price).toHaveValue('10000');
    await user.click(price);
    await user.tab();
    expect(await screen.findByText('Guardado: $30.000 la hora.')).toBeInTheDocument();
    expect(sent(fetch, 'PATCH', '/boxes/b2')).toEqual([]);
    await waitFor(() => expect(price).toHaveValue('30000'));
  });

  it('si puso mal el precio y lo corrige enseguida al general, vale la corrección', async () => {
    const patches = [];
    const { db, user } = await open({
      'PATCH /boxes/b2': async (b) => {
        patches.push(b);
        await new Promise((done) => setTimeout(done, 150)); // como por internet
        db.boxes = db.boxes.map((x) => (x.id === 'b2' ? { ...x, ...b } : x));
        return [200, { box: db.boxes[1] }];
      },
    });
    const price = within(screen.getByRole('listitem', { name: 'Box 2' })).getByLabelText(
      'Precio por hora ($)',
    );
    for (const value of ['52000', '10000']) {
      await user.clear(price);
      await user.type(price, `${value}{Enter}`);
    }
    await waitFor(() => expect(db.boxes[1].pricePerHour).toBe(10000));
    expect(patches).toEqual([{ pricePerHour: 52000 }, { pricePerHour: 10000 }]);
    await waitFor(() => expect(price).toHaveValue('10000'));
  });

  it.each([
    ['el general', 'Box 2', '10000'],
    ['el que tenía', 'Box 1', '25000'],
  ])('lo guardado que llega mientras corrige no le pisa %s', async (_name, name, back) => {
    const patches = [];
    const save = (i) => (b) => {
      patches.push(b);
      return [200, { box: { ...db.boxes[i], ...b } }]; // la lista todavía trae el de antes
    };
    const { db, refetch, user } = await open({ 'PATCH /boxes/b1': save(0), 'PATCH /boxes/b2': save(1) });
    const price = within(screen.getByRole('listitem', { name })).getByLabelText('Precio por hora ($)');
    await user.clear(price);
    await user.type(price, '52000{Enter}');
    expect(await screen.findByText('Guardado: $52.000 la hora.')).toBeInTheDocument();
    await user.clear(price);
    await user.type(price, back); // todavía no salió del campo, y recién ahora llega lo que se guardó
    db.boxes = db.boxes.map((b) => (b.name === name ? { ...b, pricePerHour: 52000 } : b));
    await act(refetch);
    expect(price).toHaveValue(back);
    await user.type(price, '{Enter}');
    await waitFor(() => expect(patches).toEqual([{ pricePerHour: 52000 }, { pricePerHour: Number(back) }]));
  });

  it('pasar a otra ventana con el cursor en el precio general no lo confirma', async () => {
    const { fetch, user } = await open();
    const price = within(screen.getByRole('listitem', { name: 'Box 2' })).getByLabelText(
      'Precio por hora ($)',
    );
    await user.click(price);
    fireEvent.blur(price); // el navegador avisa así; el cursor sigue en el campo
    expect(price).toHaveFocus();
    await new Promise((done) => setTimeout(done, 50));
    expect(sent(fetch, 'PATCH', '/boxes/b2')).toEqual([]);
  });

  it('con el cursor en el precio general, el primer toque en «Activar» no se pierde', async () => {
    const patches = [];
    const { user } = await open({
      'PATCH /boxes/b2': async (b) => {
        patches.push(b);
        await new Promise((done) => setTimeout(done, 60)); // como por internet
        return [200, { box: { ...boxes[1], ...b } }];
      },
    });
    const box = within(screen.getByRole('listitem', { name: 'Box 2' }));
    await user.click(box.getByLabelText('Precio por hora ($)'));
    await user.click(box.getByRole('button', { name: 'Desactivar' }));
    await waitFor(() => expect(patches).toEqual([{ pricePerHour: 10000 }, { active: false }]));
  });

  it('lo que cambió en otro lado se ve, menos en el campo que se está escribiendo', async () => {
    const { fetch, box, change, refetch, user } = await open();
    const price = box.getByLabelText('Precio por hora ($)');
    await user.type(box.getByLabelText('Ideal para'), ' y masajes');
    await change('boxes', { pricePerHour: 32000, desc: 'Camilla nueva.', ideal: 'otra cosa' });
    await refetch();
    await waitFor(() => expect(price).toHaveValue('32000'));
    expect(box.getByLabelText('Qué tiene')).toHaveValue('Camilla nueva.');
    expect(box.getByLabelText('Ideal para')).toHaveValue('consultas y masajes');
    await user.click(price);
    await user.tab();
    await waitFor(() =>
      expect(sent(fetch, 'PATCH', '/boxes/b1')).toEqual([{ ideal: 'consultas y masajes' }]),
    );
  });

  it('si llega un cambio mientras escribe, no le come el espacio que acaba de poner', async () => {
    const { box, change, refetch, user } = await open();
    const ideal = box.getByLabelText('Ideal para');
    await user.type(ideal, ' ');
    await change('boxes', { pricePerHour: 32000 });
    await refetch();
    await waitFor(() => expect(box.getByLabelText('Precio por hora ($)')).toHaveValue('32000'));
    await user.type(ideal, 'y masajes');
    expect(ideal).toHaveValue('consultas y masajes');
  });

  it('después de guardar un precio acá, también se ve el que se ponga en otro lado', async () => {
    const { fetch, box, change, refetch, user } = await open();
    const price = box.getByLabelText('Precio por hora ($)');
    await user.clear(price);
    await user.type(price, '$ 28.000');
    await user.tab();
    expect(await screen.findByText('Guardado: $28.000 la hora.')).toBeInTheDocument();
    await change('boxes', { pricePerHour: 32000 });
    await refetch();
    await waitFor(() => expect(price).toHaveValue('32000'));
    await user.click(price);
    await user.tab();
    expect(sent(fetch, 'PATCH', '/boxes/b1')).toEqual([{ pricePerHour: 28000 }]);
  });

  it('un precio que no se pudo guardar se vuelve a mandar al salir otra vez del campo', async () => {
    let down = true;
    const { fetch, box, user } = await open({
      'PATCH /boxes/b1': (b) =>
        down ? [500, { error: { message: 'No se pudo.' } }] : [200, { box: { ...boxes[0], ...b } }],
    });
    const price = box.getByLabelText('Precio por hora ($)');
    await user.clear(price);
    await user.type(price, '28000');
    await user.tab();
    expect(await box.findByRole('alert')).toHaveTextContent('No se pudo.');
    down = false;
    await user.click(price);
    await user.tab();
    await waitFor(() => expect(sent(fetch, 'PATCH', '/boxes/b1')).toHaveLength(2));
    await waitFor(() => expect(box.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('un equipo muestra lo que cambió en otro lado, y manda solo lo que se tocó acá', async () => {
    const { fetch, change, refetch, user } = await open();
    const section = (await screen.findByRole('heading', { name: 'Equipos para alquilar' })).closest(
      'section',
    );
    const price = await within(section).findByLabelText('Precio por hora');
    const save = within(section).getByRole('button', { name: 'Guardar' });
    expect(save).toBeDisabled();
    await user.type(within(section).getByLabelText('Descripción (opcional)'), 'Facial');
    await change('machines', { pricePerHour: 5000 });
    await refetch();
    await waitFor(() => expect(price).toHaveValue('5000'));
    await user.click(save);
    expect(await screen.findByText('Se guardó Radiofrecuencia.')).toBeInTheDocument();
    expect(sent(fetch, 'PATCH', '/catalog/machines/m1')).toEqual([{ desc: 'Facial' }]);
    await waitFor(() => expect(save).toBeDisabled());
  });
});

describe('consultorios y equipos desactivados', () => {
  it('un consultorio nuevo se crea desactivado y dice cómo activarlo', async () => {
    const created = [];
    const { db, box, user } = await open({
      'POST /boxes': (b) => {
        created.push(b);
        db.boxes = [...db.boxes, { id: 'b9', desc: '', ...b }];
        return [201, { box: db.boxes.at(-1) }];
      },
    });
    expect(box.queryByText(/Desactivado/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Agregar un consultorio' }));
    const card = within(await screen.findByRole('listitem', { name: 'Consultorio 3' }));
    expect(created).toEqual([{ name: 'Consultorio 3', active: false }]);
    expect(
      card.getByText('Desactivado: no aparece para reservar hasta que toques «Activar».'),
    ).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Activar' })).toBeInTheDocument();
  });

  it('un equipo desactivado dice cuántas reservas lo siguen teniendo', async () => {
    const { change, refetch, user } = await open({
      'PATCH /catalog/machines/m1': () => [200, { machine: { ...machines[0], active: false } }],
    });
    const section = within(
      (await screen.findByRole('heading', { name: 'Equipos para alquilar' })).closest('section'),
    );
    await change('machines', { active: false, booked: 2 });
    await user.click(await section.findByRole('button', { name: 'Desactivar' }));
    expect(await section.findByText('Hay 2 reservas que lo tienen: siguen en pie.')).toBeInTheDocument();
    await change('machines', { booked: 1 });
    await refetch();
    expect(await section.findByText('Hay 1 reserva que lo tiene: sigue en pie.')).toBeInTheDocument();
    await change('machines', { booked: 0 });
    await refetch();
    await waitFor(() => expect(section.queryByText(/en pie/)).not.toBeInTheDocument());
    expect(section.getByRole('button', { name: 'Activar' })).toBeInTheDocument();
  });
});
