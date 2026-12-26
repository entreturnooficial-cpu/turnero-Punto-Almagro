import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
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

describe('agenda de la administradora', () => {
  it('ve reservas con nombre, uso propio, horarios sin publicar, avisos y contadores', async () => {
    mockApi(adminApi());
    renderApp('/admin/agenda');
    expect(await screen.findByRole('heading', { name: 'Agenda de boxes' })).toBeInTheDocument();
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

  it('publica un horario sin publicar y lo puede deshacer', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /agenda/windows': (body) => [201, { window: { id: 'w9', ...body } }],
        'DELETE /agenda/windows/w9': () => [204, null],
      }),
    );
    renderApp('/admin/agenda');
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
    renderApp('/admin/agenda');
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
    renderApp('/admin/agenda');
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
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Reservar para un profesional/ }));
    const dialog = screen.getByRole('dialog', { name: 'Reservar para un profesional' });
    expect(await within(dialog).findByRole('combobox')).toHaveDisplayValue('Laura Gómez · Psicóloga');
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
    });
  });

  it.each([
    ['el precio de su categoría', {}, 'Todo · $24.000'],
    ['el que arregló con la administradora, si tiene', { agreedPrice: 100 }, 'Todo · $400'],
  ])('al reservar para alguien se cobra %s', async (_name, extra, total) => {
    const category = { id: 'c9', name: 'Esteticistas', pricePerHour: 6000 };
    const users = tenants.map((u) => (u.id === 'u1' ? { ...u, category, ...extra } : u));
    mockApi(adminApi({ 'GET /users': () => [200, { users }] }));
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Reservar para un profesional/ }));
    const dialog = screen.getByRole('dialog', { name: 'Reservar para un profesional' });
    expect(await within(dialog).findByRole('radio', { name: total })).toBeInTheDocument();
  });

  it('quita un horario extra publicado', async () => {
    const fetch = mockApi(adminApi({ 'DELETE /agenda/windows/w1': () => [204, null] }));
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 2 de 08:00 a 10:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Quitar publicación/ }));
    expect(await screen.findByText('Publicación quitada.')).toBeInTheDocument();
    expect(calls(fetch, 'DELETE', '/agenda/windows/w1')).toHaveLength(1);
  });

  it('abre la reserva y registra el saldo que le pagaron en efectivo', async () => {
    const fetch = mockApi(adminApi({ 'POST /bookings/r5/balance': () => [200, { reservation: {} }] }));
    renderApp('/admin/agenda');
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
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Semana' }));
    expect(await screen.findByRole('button', { name: 'Ver Viernes 27 de noviembre' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Laura/ })).toBeInTheDocument();
    expect(screen.getAllByText('Cerrado').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Ver Viernes 27 de noviembre' }));
    expect(await screen.findByRole('heading', { name: 'Viernes 27 de noviembre' })).toBeInTheDocument();
  });
});
