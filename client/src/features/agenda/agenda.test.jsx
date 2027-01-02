import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, boxes, reservation, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Las placas de la portada, una por box. */
const door = async (name) =>
  (await screen.findByRole('link', { name: `${name}: ver turnos` })).closest('article');

describe('elegir en qué box', () => {
  it('muestra cada consultorio con para qué es ideal, qué tiene, el próximo libre y cuántos quedan', async () => {
    const ideal = [{ ...boxes[0], ideal: 'masajes y depilación' }, boxes[1]];
    mockApi(
      tenantApi({
        'GET /boxes': () => [200, { boxes: ideal }],
        'GET /agenda': (_b, q) => [200, { ...agendaFor(q), boxes: ideal }],
      }),
    );
    const { router } = renderApp('/agenda');
    const one = within(await door('Box 1'));
    expect(screen.getByRole('heading', { name: '¿Dónde vas a atender, Laura?' })).toBeInTheDocument();
    expect(one.getByText('Ideal para masajes y depilación.')).toBeInTheDocument();
    expect(one.getByText('Camilla y lavamanos.')).toBeInTheDocument();
    expect(await one.findByText('$40.000')).toBeInTheDocument();
    expect(one.getByText('el turno de 4 horas')).toBeInTheDocument();
    expect(await one.findByText('Hoy, 8 a 12 h')).toBeInTheDocument();
    expect(one.getByText('12')).toBeInTheDocument();
    expect(
      one.getByRole('img', { name: /Miércoles 25 de noviembre: 2 libres.*Domingo 29 de noviembre: cerrado/ }),
    ).toBeInTheDocument();
    const two = within(await door('Box 2'));
    expect(two.queryByText(/^Ideal para/)).not.toBeInTheDocument(); // si no lo escribió, no se nombra
    expect(two.getByText('Hoy, 16 a 20 h')).toBeInTheDocument();
    expect(await screen.findByText(/Tu próximo turno · Hoy/)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('link', { name: 'Box 2: ver turnos' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 2' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/agenda/b2');
  });

  it('cada consultorio dice su precio, y con una lista, qué tiene', async () => {
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => {
          const a = agendaFor(q);
          return [200, { ...a, boxes: [a.boxes[0], { ...a.boxes[1], pricePerHour: 12000 }] }];
        },
      }),
    );
    renderApp('/agenda');
    expect(await within(await door('Box 1')).findByText('$40.000')).toBeInTheDocument();
    expect(within(await door('Box 2')).getByText('$48.000')).toBeInTheDocument();
  });

  it('si no cargan los precios, lo dice y deja reintentar', async () => {
    mockApi(tenantApi({ 'GET /settings': () => [500, { error: { code: 'X', message: 'No anda' } }] }));
    renderApp('/agenda');
    expect(
      await screen.findByText(/No pudimos cargar los precios/, {}, { timeout: 9000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  }, 12000);

  it('un link a un día entra a ese día en el consultorio que se elija', async () => {
    mockApi(tenantApi());
    renderApp('/agenda?dia=2026-11-27');
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Box 1: ver turnos' }));
    expect(await screen.findByRole('heading', { name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
  });

  it('con un solo box va derecho a sus horarios; sin ninguno, lo dice', async () => {
    const only = (list) => ({
      'GET /boxes': () => [200, { boxes: list }],
      'GET /agenda': (_b, q) => [200, { ...agendaFor(q), boxes: list }],
    });
    mockApi(tenantApi(only([boxes[1]])));
    const { router, unmount } = renderApp('/agenda');
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 2' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/agenda/b2');
    unmount();
    mockApi(tenantApi(only([])));
    renderApp('/agenda');
    expect(await screen.findByText(/Todavía no hay consultorios/)).toBeInTheDocument();
  });

  it('un consultorio que ya no está lo dice y ofrece los que hay', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b9');
    expect(await screen.findByText('Ese consultorio ya no está disponible.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver los que hay' })).toHaveAttribute('href', '/agenda');
  });

  it('«todos juntos» es solo para la administradora', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/todos');
    expect(await screen.findByText('Ese consultorio ya no está disponible.')).toBeInTheDocument();
  });
});

describe('agenda de la inquilina', () => {
  it('al pasar al otro consultorio sigue en el día que estaba mirando', async () => {
    mockApi(tenantApi());
    const { router } = renderApp('/agenda/b1?dia=2026-11-27');
    const user = userEvent.setup();
    const menu = within(await screen.findByRole('navigation', { name: 'Consultorios' }));
    await user.click(menu.getByRole('link', { name: 'Box 2' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 2' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?dia=2026-11-27');
  });

  it('muestra solo los horarios de ese box: libres, su turno y ocupados', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=dia');
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 1' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00 por \$40\.000/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Box 1 de 12:00 a 16:00: ocupado/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Box 2 de/ })).not.toBeInTheDocument();
    expect(await screen.findByText('De 8 a 20 h, en turnos de 4 h · $10.000 la hora')).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('link', { name: 'Box 2' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 2' })).toBeInTheDocument();
    // En la misma vista que estaba mirando.
    expect(await screen.findByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Tu turno en Box 2 de/ })).toBeInTheDocument();
  });

  it('cambia de día con las flechas y la tira de días', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Día siguiente' }));
    expect(screen.getByRole('heading', { name: 'Jueves 26 de noviembre' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Domingo 29 de noviembre/ }));
    expect(await screen.findByText('Este día está cerrado.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(screen.getByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
  });

  it('en un horario ocupado se anota en la lista de espera', async () => {
    const onlyOne = (agenda) => {
      for (const d of agenda.days.filter((x) => x.date !== '2026-11-25')) d.boxes.b1 = [];
      return agenda;
    };
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [200, onlyOne(agendaFor(q))],
        'POST /waitlist/toggle': () => [200, { waiting: true, count: 1 }],
      }),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Box 1 de 12:00 a 16:00: ocupado/ }));
    const dialog = screen.getByRole('dialog', { name: 'Horario ocupado' });
    await user.click(within(dialog).getByRole('button', { name: 'Avisame si se libera' }));
    expect(await screen.findByText('Listo: te avisamos si se libera.')).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/waitlist/toggle'));
    expect(JSON.parse(call[1].body)).toEqual({
      boxId: 'b1',
      date: '2026-11-25',
      start: 720,
      end: 960,
      on: true,
    });
  });

  it('si ya está en la lista, puede salir', async () => {
    mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: false, count: 1 }] }));
    renderApp('/agenda/b2?vista=dia');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Box 2 de 12:00 a 16:00: ocupado. Ya te avisamos/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Salir de la lista' }));
    expect(await screen.findByText('Saliste de la lista de espera.')).toBeInTheDocument();
  });

  it('cuenta qué tiene, para qué es ideal y cuánto sale', async () => {
    const one = {
      ...boxes[0],
      ideal: 'masajes',
      desc: 'Tiene luz con lupa, camilla y ventilador. Da a la calle.',
      pricePerHour: 8000,
    };
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [200, { ...agendaFor(q), boxes: [one, boxes[1]] }],
      }),
    );
    renderApp('/agenda/b1');
    const has = within(await screen.findByRole('region', { name: 'Qué tiene: Box 1' }));
    expect((await has.findAllByRole('listitem')).map((li) => li.textContent)).toEqual([
      'Camilla',
      'Luz con lupa',
      'Ventilador',
    ]);
    expect(has.getByText('Da a la calle.')).toBeInTheDocument();
    expect(screen.getAllByText('Ideal para masajes.').length).toBeGreaterThan(0);
    expect(await screen.findByText('$32.000')).toBeInTheDocument();
    expect(screen.getByText(/\$8\.000 la hora/)).toBeInTheDocument();
    expect(screen.queryByText(/\$10\.000 la hora/)).not.toBeInTheDocument();
  });

  it('cada consultorio se cobra a su precio', async () => {
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [
          200,
          { ...agendaFor(q), boxes: [boxes[0], { ...boxes[1], pricePerHour: 12000 }] },
        ],
      }),
    );
    renderApp('/agenda/b2');
    expect(await screen.findByText('$48.000')).toBeInTheDocument();
    expect(screen.getByText(/\$12\.000 la hora/)).toBeInTheDocument();
  });

  it('las fotos se pasan y se ven enteras', async () => {
    const one = { ...boxes[0], photos: ['aaaaaaaa', 'bbbbbbbb'] };
    mockApi(
      tenantApi({
        'GET /boxes': () => [200, { boxes: [one, boxes[1]] }],
        'GET /agenda': (_b, q) => [200, { ...agendaFor(q), boxes: [one, boxes[1]] }],
      }),
    );
    renderApp('/agenda/b1');
    const user = userEvent.setup();
    expect(await screen.findByRole('img', { name: 'Box 1, foto 1 de 2' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Foto 2 de 2' }));
    expect(screen.getByRole('button', { name: 'Foto 2 de 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: 'Box 1, foto 2 de 2' })).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Foto 1 de 2' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Ver completas' }));
    expect(within(screen.getByRole('dialog', { name: 'Box 1' })).getAllByRole('img')).toHaveLength(2);
  });
});

describe('avisame de cualquiera de ese día o de esa semana', () => {
  // En el Box 1 están ocupados todos los de 12 a 16 y, además, el jueves de 8 a 12.
  const busy = { busy: ['2026-11-26'] };
  const sent = (fetch) =>
    fetch.mock.calls
      .filter(([url]) => url.endsWith('/waitlist/toggle'))
      .map(([, { body }]) => JSON.parse(body));
  const open = async (name) => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name }));
    return { user, dialog: within(screen.getByRole('dialog')) };
  };

  it('pregunta cuál le sirve, con ese elegido, y se anota en lo que elija', async () => {
    let waiting = false;
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => {
          const agenda = agendaFor(q, busy);
          for (const it of agenda.days.flatMap((d) => d.boxes.b1))
            if (it.kind === 'ocupado') it.waiting = waiting;
          return [200, agenda];
        },
        'POST /waitlist/toggle': () => {
          waiting = true;
          return [200, { waiting, count: 5 }];
        },
      }),
    );
    renderApp('/agenda/b1?vista=semana');
    const { user, dialog } = await open(/^Box 1 el Jueves 26 de noviembre de 08:00 a 12:00: ocupado/);
    expect(screen.getByRole('dialog', { name: '¿Qué horario te sirve?' })).toBeInTheDocument();
    const options = within(dialog.getByRole('radiogroup', { name: '¿Qué horario te sirve?' }));
    expect(options.getAllByRole('radio')).toHaveLength(3);
    const one = options.getByRole('radio', { name: /^Solo ese horario/ });
    expect(one).toBeChecked();
    expect(one).toHaveFocus(); // se puede elegir con las flechas del teclado
    expect(options.getByText('Jueves 26 de noviembre, de 08:00 a 12:00')).toBeInTheDocument();
    expect(options.getByText('Jueves 26 de noviembre: 2 horarios')).toBeInTheDocument();
    await user.click(options.getByText('Del miércoles 25 al sábado 28: 5 horarios'));
    expect(options.getByRole('radio', { name: /^Cualquiera de esa semana/ })).toBeChecked();
    await user.click(dialog.getByRole('button', { name: 'Avisame si se libera' }));
    expect(
      await screen.findByText('Listo: te avisamos si se libera alguno de esos 5 horarios.'),
    ).toBeInTheDocument();
    expect(sent(fetch)).toEqual([
      { boxId: 'b1', date: '2026-11-26', start: 480, end: 720, on: true, scope: 'semana' },
    ]);
    // Cada ficha anotada lo dice.
    expect(
      await screen.findAllByRole('button', { name: /^Box 1 el .*Ya te avisamos si se libera$/ }),
    ).toHaveLength(5);
  });

  it('sin cambiar nada, es solo ese horario', async () => {
    const fetch = mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: true, count: 1 }] }));
    renderApp('/agenda/b1?vista=semana');
    const { user, dialog } = await open(/^Box 1 el Viernes 27 de noviembre de 12:00 a 16:00: ocupado/);
    await user.click(dialog.getByRole('button', { name: 'Avisame si se libera' }));
    expect(await screen.findByText('Listo: te avisamos si se libera.')).toBeInTheDocument();
    expect(sent(fetch)).toEqual([{ boxId: 'b1', date: '2026-11-27', start: 720, end: 960, on: true }]);
  });

  it('lo que eligió para un horario no queda elegido al tocar otro', async () => {
    mockApi(tenantApi({ 'GET /agenda': (_b, q) => [200, agendaFor(q, busy)] }));
    renderApp('/agenda/b1?vista=semana');
    const { user, dialog } = await open(/^Box 1 el Jueves 26 de noviembre de 08:00 a 12:00: ocupado/);
    await user.click(dialog.getByText('Cualquiera de esa semana'));
    await user.click(dialog.getAllByRole('button', { name: 'Cerrar' })[0]);
    const other = await open(/^Box 1 el Viernes 27 de noviembre de 12:00 a 16:00: ocupado/);
    expect(other.dialog.getByRole('radio', { name: /^Solo ese horario/ })).toBeChecked();
  });

  it('para salir pregunta lo mismo, contando solo los que espera', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => {
          const agenda = agendaFor(q, busy);
          for (const d of agenda.days.filter((x) => x.date <= '2026-11-26'))
            for (const it of d.boxes.b1) if (it.kind === 'ocupado') it.waiting = true;
          return [200, agenda];
        },
        'POST /waitlist/toggle': () => [200, { waiting: false, count: 2 }],
      }),
    );
    renderApp('/agenda/b1?vista=semana');
    const { user, dialog } = await open(/^Box 1 el Jueves 26 de noviembre de 08:00 a 12:00: ocupado/);
    expect(screen.getByRole('dialog', { name: 'Dejar de esperar' })).toBeInTheDocument();
    expect(dialog.getByText(/Ya estás en la lista de espera/)).toBeInTheDocument();
    expect(dialog.getByText('Del miércoles 25 al jueves 26: 3 horarios')).toBeInTheDocument();
    await user.click(dialog.getByText('Jueves 26 de noviembre: 2 horarios'));
    await user.click(dialog.getByRole('button', { name: 'Salir de la lista' }));
    expect(await screen.findByText('Listo: ya no te avisamos de esos horarios.')).toBeInTheDocument();
    expect(sent(fetch)).toEqual([
      { boxId: 'b1', date: '2026-11-26', start: 480, end: 720, on: false, scope: 'dia' },
    ]);
  });

  it('mientras se anota no se cierra: si falla se entera ahí', async () => {
    let finish;
    const message = 'Ocurrió un error inesperado. Probá de nuevo.';
    mockApi(
      tenantApi({
        'POST /waitlist/toggle': () =>
          new Promise((done) => (finish = () => done([500, { error: { message } }]))),
      }),
    );
    renderApp('/agenda/b1?vista=semana');
    const { user, dialog } = await open(/^Box 1 el Viernes 27 de noviembre de 12:00 a 16:00: ocupado/);
    await user.click(dialog.getByRole('button', { name: 'Avisame si se libera' }));
    for (const button of dialog.getAllByRole('button', { name: 'Cerrar' })) expect(button).toBeDisabled();
    await user.keyboard('{Escape}');
    finish();
    expect(await dialog.findByRole('alert')).toHaveTextContent(message);
    for (const button of dialog.getAllByRole('button', { name: 'Cerrar' })) expect(button).toBeEnabled();
  });

  it('si se liberó mientras elegía, lo dice ahí mismo y no la da por anotada', async () => {
    const message = 'Ese horario ya se liberó: cerrá esta ventana y reservalo.';
    mockApi(tenantApi({ 'POST /waitlist/toggle': () => [409, { error: { code: 'CONFLICT', message } }] }));
    renderApp('/agenda/b1?vista=semana');
    const { user, dialog } = await open(/^Box 1 el Viernes 27 de noviembre de 12:00 a 16:00: ocupado/);
    await user.click(dialog.getByText('Cualquiera de esa semana'));
    await user.click(dialog.getByRole('button', { name: 'Avisame si se libera' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(/^Listo/)).not.toBeInTheDocument();
  });
});

describe('el link de un horario que se liberó', () => {
  const link = '/agenda/b1?dia=2026-11-27&turno=480-720';
  const where = ({ router }) => router.state.location.pathname + router.state.location.search;
  const booking = () => screen.findByRole('dialog', { name: 'Reservar turno' });
  /** La agenda de siempre, con ese día del Box 1 cambiado. */
  const withDay = (items) => ({
    'GET /agenda': (_b, q) => {
      const agenda = agendaFor(q);
      for (const d of agenda.days) if (d.date === '2026-11-27') d.boxes.b1 = items;
      return [200, agenda];
    },
  });

  it('abre ese turno para reservarlo, una sola vez', async () => {
    mockApi(tenantApi());
    const app = renderApp(link);
    const dialog = await booking();
    expect(within(dialog).getByText('Viernes 27 de noviembre')).toBeInTheDocument();
    expect(within(dialog).getByText(/08:00 a 12:00/)).toBeInTheDocument();
    // Ya no dice el turno, tampoco en el historial: al recargar o volver con «atrás» no se abre otra vez.
    await waitFor(() => expect(where(app)).toBe('/agenda/b1?dia=2026-11-27'));
    expect(app.router.state.historyAction).toBe('REPLACE');
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await act(() => app.qc.invalidateQueries());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
  });

  it.each([
    ['lo tiene otra', [{ kind: 'ocupado', start: 480, end: 720 }], 'Ese turno ya lo reservó otra persona.'],
    [
      'ya lo reservó ella',
      [
        {
          kind: 'reserva',
          mine: true,
          start: 480,
          end: 720,
          reservation: { id: 'r2', status: 'confirmada' },
        },
      ],
      'Ese turno ya es tuyo: está en Mis reservas.',
    ],
    ['ese día ya no se atiende', [], 'Ese horario ya no está disponible.'],
  ])('si %s, lo dice y se queda en ese día', async (_why, items, message) => {
    mockApi(tenantApi(withDay(items)));
    const app = renderApp(link);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(where(app)).toBe('/agenda/b1?dia=2026-11-27'));
    expect(screen.getByRole('heading', { level: 2, name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
  });

  it('si el aviso es viejo, dice que ese horario ya pasó', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?dia=2026-11-24&turno=480-720');
    expect(await screen.findByText('Ese horario ya pasó.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si ya se veía ese día y no se pudo traer de nuevo, lo dice en vez de decidir con lo de antes', async () => {
    let down = false;
    const message = 'No pudimos conectarnos.';
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => (down ? [500, { error: { message } }] : [200, agendaFor(q)]),
      }),
    );
    const app = renderApp('/agenda/b1?dia=2026-11-27');
    await screen.findByRole('button', { name: /^Box 1 de 12:00 a 16:00: ocupado/ });
    down = true;
    await act(async () => {
      app.qc.invalidateQueries({ queryKey: ['agenda'] }); // lo que hace la campanita al tocar el aviso
      await app.router.navigate('/agenda/b1?dia=2026-11-27&turno=720-960');
    });
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/ya lo reservó otra persona/)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(where(app)).toBe('/agenda/b1?dia=2026-11-27'));
  });

  it('sin señal espera: al reintentar, lo abre', async () => {
    let down = true;
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) =>
          down ? [500, { error: { message: 'No pudimos conectarnos.' } }] : [200, agendaFor(q)],
      }),
    );
    const app = renderApp(link);
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(where(app)).toBe(link);
    down = false;
    await userEvent.setup().click(retry);
    expect(await booking()).toBeInTheDocument();
  });

  it('si mientras espera ya está reservando otro, no se lo cambia', async () => {
    let arrive;
    let wait = null;
    mockApi(
      tenantApi({
        'GET /agenda': async (_b, q) => {
          await wait;
          return [200, agendaFor(q)];
        },
      }),
    );
    const app = renderApp('/agenda/b1?dia=2026-11-27&vista=semana');
    const user = userEvent.setup();
    const other = await screen.findByRole('button', {
      name: /^Reservar Box 1 el Viernes 27 de noviembre de 16:00 a 20:00/,
    });
    wait = new Promise((done) => (arrive = done));
    await act(async () => {
      app.qc.invalidateQueries({ queryKey: ['agenda'] });
      await app.router.navigate('/agenda/b1?dia=2026-11-27&vista=semana&turno=480-720');
    });
    await user.click(other);
    expect(within(await booking()).getByText(/16:00 a 20:00/)).toBeInTheDocument();
    arrive();
    await waitFor(() => expect(where(app)).toBe('/agenda/b1?dia=2026-11-27&vista=semana'));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(await booking()).getByText(/16:00 a 20:00/)).toBeInTheDocument();
  });

  it('si mientras espera se va a otro día, ya no lo abre', async () => {
    let arrive;
    const wait = new Promise((done) => (arrive = done));
    mockApi(
      tenantApi({
        'GET /agenda': async (_b, q) => {
          await wait;
          return [200, agendaFor(q)];
        },
      }),
    );
    const app = renderApp(link);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Día siguiente' }));
    expect(where(app)).toBe('/agenda/b1?dia=2026-11-28');
    await act(async () => arrive());
    expect(await screen.findByRole('button', { name: /^Reservar Box 1 de 08:00/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('si la API no contesta', () => {
  const down = () => [500, { error: { message: 'No pudimos conectarnos.' } }];

  it('la portada y la página de un consultorio lo dicen y dejan reintentar', async () => {
    mockApi(tenantApi({ 'GET /boxes': down, 'GET /agenda': down }));
    const { unmount } = renderApp('/agenda');
    expect(await screen.findByText('No pudimos conectarnos.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    unmount();
    renderApp('/agenda/b1');
    expect(await screen.findByText('No pudimos conectarnos.')).toBeInTheDocument();
  });

  it('si fallan solo los horarios, se ven igual las fotos y qué tiene', async () => {
    mockApi(tenantApi({ 'GET /agenda': down }));
    const { unmount } = renderApp('/agenda');
    expect(await screen.findByText(/No pudimos cargar los horarios/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Box 1: ver turnos' })).toBeInTheDocument();
    unmount();
    renderApp('/agenda/b1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 1' })).toBeInTheDocument();
    expect(await screen.findByText('No pudimos conectarnos.')).toBeInTheDocument();
  });
});

describe('la agenda llena', () => {
  /** Todo lo que estaba libre antes de esa fecha, ocupado. */
  const fullUntil = (date) => ({
    'GET /agenda': (_b, q) => {
      const a = agendaFor(q);
      const taken = (items) =>
        items.map((it) => (it.kind === 'libre' ? { kind: 'ocupado', start: it.start, end: it.end } : it));
      const boxesOf = (d) => Object.fromEntries(Object.entries(d.boxes).map(([id, x]) => [id, taken(x)]));
      return [200, { ...a, days: a.days.map((d) => (d.date < date ? { ...d, boxes: boxesOf(d) } : d)) }];
    },
  });

  it('si en dos semanas no hay lugar, la portada dice el primero que haya después y al entrar abre esa semana', async () => {
    mockApi(tenantApi(fullUntil('2026-12-15')));
    renderApp('/agenda');
    const one = within(await door('Box 1'));
    expect(await one.findByText('Mar 15/12, 8 a 12 h')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('link', { name: 'Box 1: ver turnos' }));
    expect(
      await screen.findByRole('button', { name: /^Reservar Box 1 el Martes 15 de diciembre de 08:00/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No quedan turnos libres/)).not.toBeInTheDocument();
  });

  it('en una semana sin lugar dice cuál es el próximo y lleva a ese día', async () => {
    mockApi(tenantApi(fullUntil('2026-12-15')));
    renderApp('/agenda/b1?vista=semana&dia=2026-12-07');
    const note = await screen.findByText(/No quedan turnos libres esta semana/);
    expect(note).toHaveTextContent(
      'El próximo: Mar 15/12, 8 a 12 h. Si tocás uno ocupado, te avisamos si se libera.',
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ir a ese día' }));
    expect(
      await screen.findByRole('button', { name: /^Reservar Box 1 el Martes 15 de diciembre de 08:00/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No quedan turnos libres/)).not.toBeInTheDocument();
  });

  it('si no hay ninguno, lo dice y ofrece avisar', async () => {
    mockApi(tenantApi(fullUntil('2027-12-31')));
    renderApp('/agenda');
    expect(await within(await door('Box 1')).findByText('Sin lugar por ahora')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('link', { name: 'Box 1: ver turnos' }));
    expect(await screen.findByText(/^No quedan turnos libres por ahora/)).toHaveTextContent(
      'Si tocás uno ocupado, te avisamos si se libera.',
    );
    expect(screen.queryByRole('button', { name: 'Ir a ese día' })).not.toBeInTheDocument();
  });

  it('busca hasta el último día que se puede reservar, aunque sea muy adelante', async () => {
    mockApi(tenantApi(fullUntil('2027-01-12'))); // se reserva hasta ocho semanas: el domingo 24/1
    renderApp('/agenda');
    expect(await within(await door('Box 1')).findByText('Mar 12/1, 8 a 12 h')).toBeInTheDocument();
  });

  it('si no se pudo averiguar qué hay más adelante, no dice que no hay lugar', async () => {
    const { 'GET /agenda': full } = fullUntil('2026-12-15');
    const later = vi.fn(() => [500, { error: { message: 'Ocurrió un error inesperado.' } }]);
    mockApi(tenantApi({ 'GET /agenda': (b, q) => (q.get('from') > '2026-12-07' ? later() : full(b, q)) }));
    renderApp('/agenda');
    const one = within(await door('Box 1'));
    await waitFor(() => expect(later).toHaveBeenCalled());
    await act(async () => {});
    expect(one.queryByText('Sin lugar por ahora')).not.toBeInTheDocument();
  });

  it('un día cerrado lleva al próximo turno libre', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=dia&dia=2026-11-29');
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Próximo turno libre: Hoy, 8 a 12 h' }));
    expect(await screen.findByRole('heading', { level: 2, name: /Miércoles 25/ })).toBeInTheDocument();
  });
});

describe('la agenda en el celular', () => {
  it('con una ventana abierta, «atrás» la cierra y no se va; desde un día del mes, vuelve al mes', async () => {
    mockApi(tenantApi());
    const { router } = renderApp('/agenda');
    const user = userEvent.setup();
    const where = () => router.state.location.pathname + router.state.location.search;
    await user.click(await screen.findByRole('link', { name: 'Box 1: ver turnos' }));
    await user.click(
      await screen.findByRole('button', { name: /^Reservar Box 1 el Miércoles 25 .* de 08:00/ }),
    );
    await screen.findByRole('dialog', { name: 'Reservar turno' });
    const before = where();
    await act(() => router.navigate(-1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(where()).toBe(before);

    await user.click(screen.getByRole('button', { name: 'Mes' }));
    const month = where();
    await user.click(await screen.findByRole('button', { name: /^Viernes 27 de noviembre/ }));
    expect(await screen.findByRole('heading', { level: 2, name: /Viernes 27/ })).toBeInTheDocument();
    await act(() => router.navigate(-1));
    await waitFor(() => expect(where()).toBe(month));
    await act(() => router.navigate(-1));
    await waitFor(() => expect(where()).toBe('/agenda'));
  });

  it('si la deja abierta y vuelve otro día, no se queda en una semana que ya pasó', async () => {
    const late = new Date('2026-11-26T00:30:00Z'); // el miércoles 25 a las 21:30: hoy ya no queda nada
    vi.setSystemTime(late);
    const past = (items) => items.map((it) => (it.kind === 'libre' ? { ...it, past: true } : it));
    let today = '2026-11-25';
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => {
          const a = agendaFor(q);
          const over = (d) => (d.date <= today ? { ...d, boxes: { b1: past(d.boxes.b1), b2: [] } } : d);
          return [200, { ...a, days: a.days.map(over) }];
        },
      }),
    );
    const { router, qc } = renderApp('/agenda/b1');
    await waitFor(() => expect(router.state.location.search).toBe('?dia=2026-11-26&vista=semana'));
    today = '2026-12-01'; // vuelve el martes siguiente, también a la noche
    vi.setSystemTime(new Date('2026-12-02T00:30:00Z'));
    await act(() => qc.invalidateQueries());
    await waitFor(() => expect(router.state.location.search).toBe('?dia=2026-12-02&vista=semana'));
  });

  it('mientras llega la agenda de hoy, no va y viene a la fecha vieja', async () => {
    let wait = null; // la agenda nueva tarda
    mockApi(
      tenantApi({
        'GET /agenda': async (_b, q) => {
          await wait;
          const a = agendaFor(q);
          const over = (d) => (d.date <= '2026-11-25' ? { ...d, boxes: { b1: [], b2: [] } } : d);
          return [200, { ...a, days: a.days.map(over) }];
        },
      }),
    );
    const { router } = renderApp('/agenda/b1');
    await waitFor(() => expect(router.state.location.search).toBe('?dia=2026-11-26&vista=semana'));
    let moves = 0;
    router.subscribe(() => moves++);
    let arrive;
    wait = new Promise((done) => (arrive = done));
    vi.setSystemTime(new Date('2026-12-01T13:00:00Z')); // volvió el martes siguiente
    await act(async () => {
      const { pathname, search, state } = router.state.location;
      await router.navigate(pathname + search, { replace: true, state }); // se vuelve a dibujar, ya en otro día
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(moves).toBeLessThan(6);
    await act(async () => arrive());
    await waitFor(() => expect(router.state.location.search).toBe('?vista=semana')); // la de hoy
  });

  it('el turno que falta pagar se ve antes que el próximo', async () => {
    const holdUntil = new Date(NOW.getTime() + 10 * 60_000).toISOString();
    const unpaid = reservation({ id: 'r9', date: '2026-12-10', status: 'pendiente_pago', holdUntil });
    mockApi(tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [reservation(), unpaid] }] }));
    renderApp('/agenda');
    const chip = await screen.findByRole('link', { name: /Falta pagarlo: te lo guardamos hasta las/ });
    expect(chip).toHaveTextContent('Box 2 · Jue 10/12 · 8 a 12 h');
    expect(screen.queryByText(/Tu próximo turno/)).not.toBeInTheDocument();
  });
});
