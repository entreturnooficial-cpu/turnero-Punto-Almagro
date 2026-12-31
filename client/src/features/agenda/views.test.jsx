import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

// "Hoy" es el miércoles 25/11/2026 a las 10:00.
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const choose = async (user, view) =>
  user.click(within(await screen.findByRole('group', { name: 'Vista' })).getByRole('button', { name: view }));
const day = (name) => screen.findByRole('heading', { level: 2, name });

/** La agenda de siempre, con los turnos libres de los días que cumplen when cambiados por change. */
const agendaWith = (when, change) =>
  tenantApi({
    'GET /agenda': (_b, q) => {
      const agenda = agendaFor(q);
      for (const d of agenda.days.filter((x) => when(x.date)))
        for (const item of Object.values(d.boxes).flat())
          if (item.kind === 'libre') Object.assign(item, change);
      return [200, agenda];
    },
  });

describe('Reservar por semana', () => {
  it('muestra la semana de ese box y se reserva o se pide aviso tocando un horario', async () => {
    mockApi(tenantApi());
    const { router, unmount } = renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    await choose(user, 'Semana');
    expect(router.state.location.search).toBe('?vista=semana');
    expect(await screen.findAllByRole('button', { name: /^Ver / })).toHaveLength(7);
    expect(screen.getAllByText('Cerrado')).toHaveLength(1); // el domingo
    expect(screen.queryByRole('button', { name: /Box 2 el/ })).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Reservar Box 1 el Viernes 27 de noviembre de 08:00 a 12:00 por $40.000',
      }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Reservar turno' });
    expect(within(dialog).getByText('Viernes 27 de noviembre')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cerrar' }));

    await user.click(
      screen.getByRole('button', { name: /^Box 1 el Jueves 26 de noviembre de 12:00 a 16:00: ocupado/ }),
    );
    expect(screen.getByRole('dialog', { name: 'Horario ocupado' })).toBeInTheDocument();
    unmount();

    renderApp('/agenda/b2'); // sin haber elegido, se abre por semana
    expect(
      await screen.findByRole('button', { name: /^Tu turno en Box 2 el Miércoles 25 de noviembre/ }),
    ).toBeInTheDocument();
  });

  it('pasa de semana y vuelve a hoy sin salir de la vista', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=semana');
    const user = userEvent.setup();
    expect(await screen.findByText('23 al 29 de noviembre')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoy' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    expect(await screen.findByRole('button', { name: 'Ver Lunes 30 de noviembre' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByRole('button', { name: 'Ver Miércoles 25 de noviembre' })).toBeInTheDocument();
  });

  it('un turno corto usa menos renglones, para que se lea entero', async () => {
    const short = { kind: 'libre', start: 480, end: 540, price: 10000 };
    mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => {
          const a = agendaFor(q);
          return [200, { ...a, days: a.days.map((d) => ({ ...d, boxes: { ...d.boxes, b1: [short] } })) }];
        },
      }),
    );
    renderApp('/agenda/b1?vista=semana');
    const [turn] = await screen.findAllByRole('button', { name: /^Reservar Box 1/ });
    expect(turn.closest('.solo-turn')).toHaveClass('is-tiny');
    expect(turn.closest('.solo-week').style.getPropertyValue('--hour')).toBe('34px');
  });

  it('si esta semana no queda nada libre, abre la que viene', async () => {
    mockApi(agendaWith((date) => date < '2026-11-30', { past: true }));
    renderApp('/agenda/b1');
    expect(await screen.findByRole('button', { name: 'Ver Lunes 30 de noviembre' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true');
    // Ese día no lo eligió ella: el otro box abre en el suyo.
    expect(screen.getByRole('link', { name: 'Box 2' })).toHaveAttribute('href', '/agenda/b2?vista=semana');
  });
});

describe('Reservar por mes', () => {
  it('cada día dice cuántos turnos libres quedan y cuáles son suyos, y al tocarlo se abre', async () => {
    const fetch = mockApi(tenantApi());
    renderApp('/agenda/b2');
    const user = userEvent.setup();
    await choose(user, 'Mes');
    expect(await screen.findByText('Noviembre de 2026')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Miércoles 25 de noviembre: 1 libre. Tu turno de 8 a 12 h' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Domingo 29 de noviembre: cerrado' })).toBeInTheDocument();
    // Pide semanas enteras, del lunes 26/10 al domingo 6/12.
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/agenda?from=2026-10-26&to=2026-12-06'))).toBe(
      true,
    );

    await user.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(await screen.findByText('Diciembre de 2026')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /^Jueves 10 de diciembre: 3 libres/ }));
    expect(await day('Jueves 10 de diciembre')).toBeInTheDocument();
  });

  it('avisa hasta cuándo se puede reservar solo si se mira más allá', async () => {
    const note = 'Por ahora se puede reservar hasta el domingo 24 de enero.'; // 8 semanas
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=mes&dia=2026-12-10');
    const user = userEvent.setup();
    expect(await screen.findByText('Diciembre de 2026')).toBeInTheDocument();
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(await screen.findByText(note)).toBeInTheDocument();
  });
});

describe('lo que vale en las tres vistas', () => {
  it('un turno que todavía no se puede reservar no cuenta como libre', async () => {
    mockApi(agendaWith((date) => date >= '2026-12-07', { locked: true }));
    renderApp('/agenda/b1?dia=2026-12-09');
    const user = userEvent.setup();
    const thursday = { name: 'Jueves 10 de diciembre: todavía no' };
    expect(await screen.findByRole('button', thursday)).toBeInTheDocument();
    await choose(user, 'Semana');
    expect((await screen.findAllByText('Todavía no')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Reservar / })).not.toBeInTheDocument();
    await choose(user, 'Mes');
    expect(await screen.findByRole('button', thursday)).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /^Jueves 3 de diciembre: 2 libres/ }),
    ).toBeInTheDocument();
  });

  it('se acuerda de la vista elegida; un link a un día abre ese día', async () => {
    mockApi(tenantApi());
    const first = renderApp('/agenda/b1');
    const user = userEvent.setup();
    await choose(user, 'Mes');
    first.unmount();

    const month = renderApp('/agenda/b2'); // también en el otro box
    expect(await screen.findByText('Noviembre de 2026')).toBeInTheDocument();
    await choose(user, 'Semana');
    month.unmount();

    const second = renderApp('/agenda/b1');
    await user.click(await screen.findByRole('button', { name: 'Ver Jueves 26 de noviembre' }));
    expect(await day('Jueves 26 de noviembre')).toBeInTheDocument();
    // «Hoy» muestra el día de hoy: no vuelve a la semana guardada.
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await day('Miércoles 25 de noviembre')).toBeInTheDocument();
    second.unmount();

    renderApp('/agenda/b1?dia=2026-11-27');
    expect(await day('Viernes 27 de noviembre')).toBeInTheDocument();
  });

  it('«Hoy» se queda en hoy aunque ya no queden turnos libres', async () => {
    mockApi(agendaWith((date) => date === '2026-11-25', { past: true }));
    const { router } = renderApp('/agenda/b1?dia=2026-11-27');
    const user = userEvent.setup();
    await screen.findByRole('button', { name: /Reservar Box 1 de 08:00/ });
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    await waitFor(() => expect(router.state.location.search).toBe('?vista=dia'));
    await new Promise((resolve) => setTimeout(resolve, 100)); // si se fuera a correr de día, ya lo hubiera hecho
    expect(await day('Miércoles 25 de noviembre')).toBeInTheDocument();
  });
});

describe('la agenda de la administradora por mes', () => {
  it('dice quién reservó y lo que usa ella, y abre el día', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await choose(user, 'Mes');
    const today = await screen.findByRole('button', {
      name: /^Miércoles 25 de noviembre: \d+ libres\. Laura de 8 a 12 h, Vos de 12 a 14 h$/,
    });
    expect(screen.getByText('Uso propio')).toBeInTheDocument();
    await user.click(today);
    expect(await day('Miércoles 25 de noviembre')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /reserva de Laura Gómez/ })).toBeInTheDocument();
  });
});
