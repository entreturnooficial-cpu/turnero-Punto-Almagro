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
    const fetch = mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: true }] }));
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
    mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: false }] }));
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
