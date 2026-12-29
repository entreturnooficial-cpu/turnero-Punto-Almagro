import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { addMonths, daysBetween, fmtMonth, monthRange } from '../../shared/utils/format.js';

// "Hoy" es el miércoles 25/11/2026 a las 10:00.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ranges = (fetch) =>
  fetch.mock.calls.filter(([url]) => /\/agenda\?/.test(url)).map(([url]) => url.split('?')[1]);
const choose = async (user, view) =>
  user.click(within(await screen.findByRole('group', { name: 'Vista' })).getByRole('button', { name: view }));

describe('el mes', () => {
  it('va en semanas enteras y nunca pide más días de los que da el servidor', () => {
    expect(monthRange('2027-01-14')).toEqual({ from: '2026-12-28', to: '2027-01-31' });
    expect(monthRange('2026-11-25')).toEqual({ from: '2026-10-26', to: '2026-12-06' });
    for (let i = 0; i < 60; i++) {
      const { from, to } = monthRange(addMonths('2026-01-31', i));
      expect((daysBetween(from, to) + 1) % 7).toBe(0);
      expect(daysBetween(from, to) + 1).toBeLessThanOrEqual(42);
    }
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-01');
    expect(fmtMonth('2027-01-14')).toBe('Enero de 2027');
  });
});

describe('Reservar por semana y por mes', () => {
  it('en la semana ve los tres estados y reserva tocando un horario', async () => {
    mockApi(tenantApi());
    const { router } = renderApp('/agenda');
    const user = userEvent.setup();
    await choose(user, 'Semana');
    expect(router.state.location.search).toBe('?vista=semana');
    expect(await screen.findAllByRole('button', { name: /^Ver / })).toHaveLength(7);
    expect(
      screen.getByRole('button', { name: /^Tu turno en Box 2 el Miércoles 25 de noviembre/ }),
    ).toHaveTextContent('8 a 12 hTu turno');
    expect(screen.getAllByText('Cerrado')).toHaveLength(2); // el domingo, en los dos boxes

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
  });

  it('pasa de semana y vuelve a hoy sin salir de la vista', async () => {
    mockApi(tenantApi());
    renderApp('/agenda?vista=semana');
    const user = userEvent.setup();
    expect(await screen.findByText('23 al 29 de noviembre')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hoy' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    expect(await screen.findByRole('button', { name: 'Ver Lunes 30 de noviembre' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByRole('button', { name: 'Ver Miércoles 25 de noviembre' })).toBeInTheDocument();
  });

  it('en el mes ve cuántos turnos libres hay y los suyos, y abre el día que toca', async () => {
    const fetch = mockApi(tenantApi());
    const { router } = renderApp('/agenda');
    const user = userEvent.setup();
    await choose(user, 'Mes');
    expect(await screen.findByText('Noviembre de 2026')).toBeInTheDocument();
    await waitFor(() => expect(ranges(fetch)).toContain('from=2026-10-26&to=2026-12-06'));
    expect(
      await screen.findByRole('button', {
        name: 'Miércoles 25 de noviembre: 3 libres. Box 2 de 8 a 12 h',
      }),
    ).toHaveTextContent('258 a 12 · Box 23 libres');
    expect(screen.getByRole('button', { name: 'Domingo 29 de noviembre: cerrado' })).toBeInTheDocument();
    expect(screen.getByText('Turnos libres ese día')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(await screen.findByText('Diciembre de 2026')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /^Jueves 10 de diciembre: 5 libres/ }));
    expect(await screen.findByRole('heading', { name: 'Jueves 10 de diciembre' })).toBeInTheDocument();
    expect(new URLSearchParams(router.state.location.search).get('dia')).toBe('2026-12-10');
  });

  it('lo que todavía no se puede reservar no figura como libre, en ninguna vista', async () => {
    const locked = (q) => {
      const a = agendaFor(q);
      for (const d of a.days)
        if (d.date >= '2026-12-07')
          for (const it of Object.values(d.boxes).flat()) if (it.kind === 'libre') it.locked = true;
      return a;
    };
    mockApi(tenantApi({ 'GET /agenda': (_b, q) => [200, locked(q)] }));
    renderApp('/agenda?dia=2026-12-09');
    const user = userEvent.setup();
    expect(
      await screen.findByRole('button', { name: 'Jueves 10 de diciembre: todavía no' }),
    ).toBeInTheDocument();
    await choose(user, 'Semana');
    expect((await screen.findAllByText('Todavía no')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Reservar / })).not.toBeInTheDocument();
    await choose(user, 'Mes');
    expect(
      await screen.findByRole('button', { name: 'Jueves 10 de diciembre: todavía no' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Jueves 3 de diciembre: 5 libres/ })).toBeInTheDocument();
  });

  it('si hoy ya no quedan turnos, va al primer día con lugar sin salir de la vista elegida', async () => {
    localStorage.setItem('onzari-vista-reservar', 'semana');
    // Esta semana no queda nada libre: pasa sola a la que viene.
    const full = (q) => {
      const a = agendaFor(q);
      for (const d of a.days)
        if (d.date < '2026-11-30')
          for (const items of Object.values(d.boxes)) items.forEach((it) => (it.past = true));
      return a;
    };
    mockApi(tenantApi({ 'GET /agenda': (_b, q) => [200, full(q)] }));
    const { router } = renderApp('/agenda');
    expect(await screen.findByRole('button', { name: 'Ver Lunes 30 de noviembre' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?dia=2026-11-30&vista=semana');
    expect(screen.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('si mira más allá de lo que se puede reservar, dice hasta cuándo', async () => {
    const note = /Por ahora se puede reservar hasta el domingo 24 de enero\./; // 8 semanas
    mockApi(tenantApi());
    renderApp('/agenda?vista=mes&dia=2026-12-10');
    const user = userEvent.setup();
    expect(await screen.findByText('Diciembre de 2026')).toBeInTheDocument();
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(await screen.findByText(note)).toBeInTheDocument();
  });

  it('se acuerda de la vista elegida, pero un link a un día abre ese día', async () => {
    mockApi(tenantApi());
    const first = renderApp('/agenda');
    const user = userEvent.setup();
    await choose(user, 'Semana');
    first.unmount();

    const again = renderApp('/agenda');
    expect(await screen.findByRole('button', { name: 'Ver Jueves 26 de noviembre' })).toBeInTheDocument();
    // Pasar de semana y abrir un día anda igual que si la hubiera elegido recién.
    await user.click(screen.getByRole('button', { name: 'Semana siguiente' }));
    await user.click(await screen.findByRole('button', { name: 'Ver Jueves 3 de diciembre' }));
    expect(await screen.findByRole('heading', { name: 'Jueves 3 de diciembre' })).toBeInTheDocument();
    again.unmount();

    renderApp('/agenda?dia=2026-11-27');
    expect(await screen.findByRole('heading', { name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
    // "Hoy" muestra hoy, sin saltar a la vista guardada.
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Día' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('"Hoy" se queda en hoy aunque ya no queden turnos libres', async () => {
    localStorage.setItem('onzari-vista-reservar', 'mes');
    const noneToday = (q) => {
      const a = agendaFor(q);
      for (const d of a.days)
        if (d.date === '2026-11-25')
          for (const items of Object.values(d.boxes)) items.forEach((it) => (it.past = true));
      return a;
    };
    mockApi(tenantApi({ 'GET /agenda': (_b, q) => [200, noneToday(q)] }));
    renderApp('/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Viernes 27 de noviembre: \d+ libres/ }));
    expect(await screen.findByRole('heading', { name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 150)); // tiempo para que se corra, si se fuera a correr
    expect(screen.getByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
  });
});

describe('la agenda de la administradora por mes', () => {
  it('ve quién reservó y lo que usa ella, y abre el día', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await choose(user, 'Mes');
    const today = await screen.findByRole('button', {
      name: /^Miércoles 25 de noviembre: \d+ libres\. Laura de 8 a 12 h, Vos de 12 a 14 h$/,
    });
    expect(within(today).getByText('8 a 12 · Laura')).toBeInTheDocument();
    expect(within(today).getByText('12 a 14 · Vos')).toBeInTheDocument();
    expect(screen.getByText('Uso propio')).toBeInTheDocument();
    await user.click(today);
    expect(await screen.findByRole('heading', { name: 'Miércoles 25 de noviembre' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /reserva de Laura Gómez/ })).toBeInTheDocument();
  });
});
