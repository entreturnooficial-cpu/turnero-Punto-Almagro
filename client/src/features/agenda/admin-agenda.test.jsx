import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { boxes, NOW } from '../../test/fixtures.js';
import { adminApi, tenants } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const calls = (fetch, method, path) =>
  fetch.mock.calls.filter(([url, o]) => (o.method ?? 'GET') === method && url.split('?')[0].endsWith(path));

describe('elegir qué box mirar', () => {
  it('cada uno dice su próxima reserva, y se pueden ver los dos juntos', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda');
    expect(await screen.findByRole('heading', { name: '¿Cuál querés ver, Yanina?' })).toBeInTheDocument();
    const one = within((await screen.findByRole('link', { name: 'Box 1: ver agenda' })).closest('article'));
    expect(await one.findByText('Hoy, 8 a 12 h')).toBeInTheDocument();
    expect(one.getByText('Laura Gómez')).toBeInTheDocument();
    expect(screen.getByText('Ninguna en 14 días')).toBeInTheDocument(); // Box 2
    expect(await screen.findByRole('link', { name: /1 solicitud nueva/ })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('link', { name: 'Ver los dos juntos' }));
    expect(await screen.findByRole('heading', { name: 'Agenda de consultorios' })).toBeInTheDocument();
  });

  it('adentro ve solo ese consultorio, con las mismas herramientas', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda/b1?vista=dia');
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 1' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /reserva de Laura Gómez/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Box 2 de/ })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Lo uso yo' }));
    expect(screen.getByRole('checkbox', { name: 'Box 1' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Box 2' })).not.toBeChecked();
  });

  it('desde la portada, el consultorio se abre por semana', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda');
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Box 1: ver agenda' }));
    expect(await screen.findByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('button', { name: 'Ver Jueves 26 de noviembre' })).toBeInTheDocument();
  });

  it('lo que hace en otro consultorio lo dice, y va a mostrarlo', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /agenda/windows': (body) => [201, { window: { id: 'w9', ...body } }],
        'DELETE /agenda/windows/w9': () => [204, null],
      }),
    );
    const { router } = renderApp('/admin/agenda/b1');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publicar horario' }));
    const form = within(screen.getByRole('dialog', { name: 'Publicar horario libre' }));
    await user.selectOptions(form.getByLabelText('Consultorio'), 'Box 2');
    await user.click(form.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Horario publicado en Box 2: 14:00 a 16:00.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Box 2' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?dia=2026-11-25&vista=semana');
    // Se puede deshacer aunque la página se haya abierto de nuevo.
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(await screen.findByText('Publicación quitada.')).toBeInTheDocument();
    expect(calls(fetch, 'DELETE', '/agenda/windows/w9')).toHaveLength(1);
  });

  it('un link a un día (el de los mails) abre ese día con los dos juntos', async () => {
    mockApi(adminApi());
    const { router } = renderApp('/admin/agenda?dia=2026-11-27');
    expect(await screen.findByRole('heading', { name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/agenda/todos');
  });

  it('si el link dice qué reserva es, la abre una sola vez; si ya no está, lo dice', async () => {
    mockApi(
      adminApi({
        'GET /bookings/r9': () => [
          404,
          { error: { code: 'NOT_FOUND', message: 'No encontramos esa reserva.' } },
        ],
      }),
    );
    const { router, qc, unmount } = renderApp('/admin/agenda?dia=2026-11-25&turno=r5');
    const where = () => router.state.location.pathname + router.state.location.search;
    const dialog = await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' });
    expect(within(dialog).getByText('$20.000 de $40.000 · saldo $20.000')).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe('/admin/agenda/todos?dia=2026-11-25'));
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await act(() => qc.invalidateQueries());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();

    renderApp('/admin/agenda?dia=2026-11-25&turno=r9');
    expect(
      await within(await screen.findByRole('dialog')).findByText('No encontramos esa reserva.'),
    ).toBeInTheDocument();
  });
});

describe('agenda de la administradora', () => {
  it('ve reservas con nombre, uso propio, horarios sin publicar, avisos y contadores', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda/todos');
    expect(await screen.findByRole('heading', { name: 'Agenda de consultorios' })).toBeInTheDocument();
    const res = await screen.findByRole('button', { name: /reserva de Laura Gómez, Saldo \$20\.000/ });
    expect(within(res).getByText('Psicóloga')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Box 1 de 12:00 a 14:00: uso propio/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /transferencia/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /1 solicitud nueva/ })).toHaveAttribute(
      'href',
      '/admin/profesionales',
    );
    // Contadores del menú (barra de arriba y pestañas)
    const nav = screen.getAllByRole('navigation', { name: 'Secciones' })[0];
    expect(within(nav).getByRole('link', { name: /Profesionales/ })).toHaveTextContent('1');
    // Facturación (ARCA) tiene su sección en el menú, al lado de Resumen
    expect(within(nav).getByRole('link', { name: 'Facturación' })).toHaveAttribute(
      'href',
      '/admin/facturacion',
    );
    expect(within(nav).queryByRole('link', { name: /Inquilinos/ })).not.toBeInTheDocument();
  });

  it('el encabezado de cada consultorio muestra qué tiene y cuánto sale', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda/todos');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Qué tiene Box 1' }));
    const info = within(await screen.findByRole('dialog', { name: 'Box 1' }));
    expect(info.getByText('Camilla y lavamanos.')).toBeInTheDocument();
    expect(info.getByText('4 horas · $40.000')).toBeInTheDocument();
  });

  it('publica un horario sin publicar y lo puede deshacer', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /agenda/windows': (body) => [201, { window: { id: 'w9', ...body } }],
        'DELETE /agenda/windows/w9': () => [204, null],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' }));
    expect(await screen.findByText('Publicado: 14:00 a 16:00. Ya se puede reservar.')).toBeInTheDocument();
    expect(JSON.parse(calls(fetch, 'POST', '/agenda/windows')[0][1].body)).toEqual({
      boxId: 'b1',
      date: '2026-11-25',
      start: 840,
      end: 960,
    });
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(await screen.findByText('Publicación quitada.')).toBeInTheDocument();
    expect(calls(fetch, 'DELETE', '/agenda/windows/w9')).toHaveLength(1);
  });

  it('bloquea un horario, ofrece publicar lo que quedó libre y se puede deshacer', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /agenda/blocks': (body) => [201, { block: { id: 'k9', ...body }, removedWindows: [] }],
        'POST /agenda/windows': (body) => [201, { window: { id: 'w9', ...body } }],
        'DELETE /agenda/blocks/k9': () => [200, { restoredWindows: [] }],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Lo uso yo' }));
    const form = screen.getByRole('dialog', { name: 'Bloquear horario' });
    await user.type(within(form).getByLabelText('Nota (solo la ves vos)'), 'Supervisión');
    await user.click(within(form).getByRole('button', { name: 'Bloquear' }));

    const gaps = await screen.findByRole('dialog', { name: 'Horario bloqueado' });
    expect(JSON.parse(calls(fetch, 'POST', '/agenda/blocks')[0][1].body)).toEqual({
      boxIds: ['b1'],
      date: '2026-11-25',
      start: 480,
      end: 720,
      weekly: false,
      note: 'Supervisión',
    });
    await user.click(within(gaps).getByRole('button', { name: 'Publicar' }));
    expect(await within(gaps).findByText('Publicado')).toBeInTheDocument();
    await user.click(within(gaps).getByRole('button', { name: 'Listo' }));

    await user.click(screen.getAllByRole('button', { name: 'Deshacer' })[0]);
    expect(await screen.findByText('Listo, se deshizo el bloqueo.')).toBeInTheDocument();
    expect(calls(fetch, 'DELETE', '/agenda/blocks/k9')[0][0]).toContain('undo=true');
  });

  it('libera un horario de uso propio', async () => {
    const fetch = mockApi(adminApi({ 'DELETE /agenda/blocks/k1': () => [200, { restoredWindows: [] }] }));
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /uso propio/ }));
    const dialog = screen.getByRole('dialog', { name: 'Uso propio · Box 1' });
    expect(within(dialog).getByText('Pacientes propios')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Liberar horario' }));
    expect(await screen.findByText('Horario liberado: ya se puede reservar.')).toBeInTheDocument();
    expect(calls(fetch, 'DELETE', '/agenda/blocks/k1')[0][0]).not.toContain('undo');
  });

  it('reserva un horario libre para un profesional', async () => {
    const fetch = mockApi(
      adminApi({ 'POST /bookings/admin': (body) => [201, { reservation: { id: 'r9', ...body } }] }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Reservar para un profesional/ }));
    const dialog = screen.getByRole('dialog', { name: 'Reservar para un profesional' });
    await user.selectOptions(await within(dialog).findByRole('combobox'), 'Laura Gómez · Psicóloga');
    await user.click(within(dialog).getByRole('radio', { name: /Seña/ }));
    expect(within(dialog).queryByRole('radio', { name: 'Transferencia' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reservar' }));
    expect(
      await screen.findByText('Reserva cargada para Laura Gómez. Se le avisó por mail.'),
    ).toBeInTheDocument();
    expect(JSON.parse(calls(fetch, 'POST', '/bookings/admin')[0][1].body)).toEqual({
      tenantId: 'u1',
      boxId: 'b1',
      date: '2026-11-25',
      start: 960,
      end: 1200,
      charge: 'sena',
      method: 'efectivo',
      total: 40000,
      deposit: 12000,
    });
  });

  it.each([
    ['el precio del consultorio', {}, 'Todo · $24.000'],
    ['el que arregló con la administradora, si tiene', { agreedPrice: 100 }, 'Todo · $400'],
  ])('al reservar para alguien se cobra %s', async (_name, extra, total) => {
    const users = tenants.map((u) => (u.id === 'u1' ? { ...u, ...extra } : u));
    const priced = boxes.map((b) => ({ ...b, pricePerHour: 6000 }));
    mockApi(
      adminApi({
        'GET /users': () => [200, { users }],
        'GET /boxes': () => [200, { boxes: priced }],
        'GET /agenda': (b, q) => {
          const [status, body] = adminApi()['GET /agenda'](b, q);
          return [status, { ...body, boxes: priced }];
        },
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Reservar para un profesional/ }));
    const dialog = screen.getByRole('dialog', { name: 'Reservar para un profesional' });
    await user.selectOptions(await within(dialog).findByRole('combobox'), 'Laura Gómez · Psicóloga');
    expect(within(dialog).getByRole('radio', { name: total })).toBeInTheDocument();
  });

  it('quita un horario extra publicado', async () => {
    const fetch = mockApi(adminApi({ 'DELETE /agenda/windows/w1': () => [204, null] }));
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 2 de 08:00 a 10:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Quitar publicación/ }));
    expect(await screen.findByText('Publicación quitada.')).toBeInTheDocument();
    expect(calls(fetch, 'DELETE', '/agenda/windows/w1')).toHaveLength(1);
  });

  it('abre la reserva y registra el saldo que le pagaron en efectivo', async () => {
    const fetch = mockApi(adminApi({ 'POST /bookings/r5/balance': () => [200, { reservation: {} }] }));
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /reserva de Laura Gómez/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' });
    expect(await within(dialog).findByText(/saldo \$20\.000/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Aprobar pago/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Registrar saldo cobrado en efectivo' }));
    const confirm = screen.getByRole('dialog', { name: 'Registrar pago del saldo' });
    await user.click(within(confirm).getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText('Saldo registrado. Se le avisó por mail.')).toBeInTheDocument();
    expect(JSON.parse(calls(fetch, 'POST', '/bookings/r5/balance')[0][1].body)).toEqual({
      method: 'efectivo',
    });
  });

  it('la vista semanal muestra la semana y vuelve al día al tocarlo', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Semana' }));
    expect(await screen.findByRole('button', { name: 'Ver Viernes 27 de noviembre' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Laura/ })).toBeInTheDocument();
    expect(screen.getAllByText('Cerrado').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Ver Viernes 27 de noviembre' }));
    expect(await screen.findByRole('heading', { name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
  });
});
