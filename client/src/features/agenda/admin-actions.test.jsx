import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, TODAY } from '../../test/fixtures.js';
import { adminAgendaFor, adminApi } from '../../test/admin-fixtures.js';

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
const bodyOf = ([, o]) => JSON.parse(o.body);
const fails = (status, message) => () => [status, { error: { code: 'X', message } }];
/** La agenda con el uso propio del Box 1 todas las semanas. */
const weekly = (_b, q) => {
  const a = adminAgendaFor(q);
  for (const d of a.days)
    d.boxes.b1 = d.boxes.b1.map((it) => (it.kind === 'bloqueo' ? { ...it, recurring: true } : it));
  return [200, a];
};

/** La agenda de los dos juntos, por día, con lo que conteste la API. */
async function open(api) {
  const fetch = mockApi(adminApi(api));
  const app = renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /uso propio/ }));
  const dialog = () => within(screen.getByRole('dialog'));
  return { ...app, fetch, user, dialog };
}

describe('liberar un horario', () => {
  it.each([
    [{ free: true }, 'Horario liberado: ya se puede reservar.'],
    [{ free: false }, 'Horario liberado.'], // un día cerrado, algo que ya empezó…
  ])('dice si se puede reservar: %o', async (answer, text) => {
    const { user, dialog } = await open({ 'DELETE /agenda/blocks/k1': () => [200, answer] });
    await user.click(dialog().getByRole('button', { name: 'Liberar horario' }));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('de un bloqueo de todas las semanas, liberar solo ese día se puede deshacer', async () => {
    const { fetch, user, dialog } = await open({
      'GET /agenda': weekly,
      'DELETE /agenda/blocks/k1': () => [200, {}],
      'POST /agenda/blocks/k1/days': () => [200, { block: { id: 'k1' } }],
    });
    await user.click(dialog().getByRole('button', { name: 'Liberar solo este día' }));
    await user.click(await screen.findByRole('button', { name: 'Deshacer' }));
    expect(await screen.findByText('Listo, ese día sigue bloqueado.')).toBeInTheDocument();
    expect(bodyOf(calls(fetch, 'POST', '/agenda/blocks/k1/days')[0])).toEqual({ date: TODAY });
  });

  it('y quitarlo de todas las semanas también: vuelve desde el mismo día y con los que ya había liberado', async () => {
    const block = { id: 'k1', fromDate: '2026-11-04', exceptions: ['2026-11-18'] };
    const { fetch, user, dialog, router } = await open({
      'GET /agenda': weekly,
      'DELETE /agenda/blocks/k1': () => [200, { block }],
      'POST /agenda/blocks': () => [201, { block: { id: 'k2' } }],
    });
    await user.click(dialog().getByRole('button', { name: 'Quitar todas las semanas' }));
    expect(await screen.findByText('Quitaste el bloqueo de todas las semanas.')).toBeInTheDocument();
    await router.navigate('/admin/pagos'); // aunque se haya ido a otra pantalla
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(await screen.findByText('Listo, sigue bloqueado todas las semanas.')).toBeInTheDocument();
    expect(bodyOf(calls(fetch, 'POST', '/agenda/blocks')[0])).toEqual({
      boxId: 'b1',
      date: '2026-11-04',
      start: 720,
      end: 840,
      note: 'Pacientes propios',
      weekly: true,
      exceptions: ['2026-11-18'],
    });
  });

  it('si no se puede deshacer porque lo reservaron, lo dice', async () => {
    const taken = 'El Mié 25/11 en ese horario hay una reserva de Laura Gómez (12:00 a 14:00).';
    const { user, dialog, router } = await open({
      'DELETE /agenda/blocks/k1': () => [200, { free: true }],
      'POST /agenda/blocks': fails(409, taken),
    });
    await user.click(dialog().getByRole('button', { name: 'Liberar horario' }));
    await screen.findByText(/^Horario liberado/);
    await router.navigate('/admin/pagos');
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(await screen.findByText(taken)).toBeInTheDocument();
  });
});

describe('cuando algo no sale', () => {
  it('el motivo se lleva a la vista: en el celular quedaba abajo y parecía que el botón no andaba', async () => {
    const show = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = show;
    const { user, dialog } = await open({
      'DELETE /agenda/blocks/k1': fails(404, 'Ese bloqueo ya no existe.'),
    });
    show.mockClear();
    await user.click(dialog().getByRole('button', { name: 'Liberar horario' }));
    const alert = await dialog().findByRole('alert');
    expect(show.mock.contexts).toContain(alert);
    delete window.HTMLElement.prototype.scrollIntoView;
  });

  it('se trae la agenda de nuevo, y la ventana que sigue empieza sin ese error', async () => {
    const { fetch, user, dialog } = await open({
      'DELETE /agenda/blocks/k1': fails(404, 'Ese bloqueo ya no existe.'),
      'DELETE /agenda/windows/w1': fails(404, 'Ese rato libre ya no existe.'),
    });
    const before = calls(fetch, 'GET', '/agenda').length;
    await user.click(dialog().getByRole('button', { name: 'Liberar horario' }));
    expect(await dialog().findByRole('alert')).toHaveTextContent('Ese bloqueo ya no existe.');
    await waitFor(() => expect(calls(fetch, 'GET', '/agenda').length).toBeGreaterThan(before));
    await user.click(dialog().getAllByRole('button', { name: 'Cerrar' })[0]);
    await user.click(screen.getByRole('button', { name: /uso propio/ }));
    expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
    await user.click(dialog().getAllByRole('button', { name: 'Cerrar' })[0]);

    await user.click(screen.getByRole('button', { name: 'Box 2 de 08:00 a 10:00: libre' }));
    await user.click(dialog().getByRole('button', { name: /Quitar publicación/ }));
    expect(await dialog().findByRole('alert')).toHaveTextContent('Ese rato libre ya no existe.');
    await user.click(dialog().getByRole('button', { name: 'Cerrar' }));
    await user.click(screen.getByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
    expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un solo «Reintentar» recupera toda la pantalla', async () => {
    let down = true;
    const healthy = adminApi();
    const paths = ['/boxes', '/agenda', '/settings', '/stats'];
    const api = Object.fromEntries(
      paths.map((p) => [
        `GET ${p}`,
        (b, q) => (down ? fails(500, 'Ocurrió un error inesperado.')() : healthy[`GET ${p}`](b, q)),
      ]),
    );
    mockApi(adminApi(api));
    renderApp('/admin/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    down = false;
    await user.click(retry);
    expect(await screen.findByRole('button', { name: /reserva de Laura Gómez/ })).toBeInTheDocument();
    expect(await screen.findByText('Hoy, 8 a 12 h')).toBeInTheDocument(); // la próxima reserva, en la placa
    expect(await screen.findByRole('link', { name: /1 solicitud nueva/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });
});

describe('publicar un rato', () => {
  it('dos toques seguidos son uno', async () => {
    let answer;
    const fetch = mockApi(
      adminApi({
        'POST /agenda/windows': (body) =>
          new Promise((done) => (answer = () => done([201, { window: { id: 'w9', ...body } }]))),
      }),
    );
    renderApp('/admin/agenda/todos');
    const gap = await screen.findByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' });
    const user = userEvent.setup();
    await user.click(gap);
    await user.click(gap);
    answer();
    expect(await screen.findByText('Publicado: 14:00 a 16:00. Ya se puede reservar.')).toBeInTheDocument();
    expect(calls(fetch, 'POST', '/agenda/windows')).toHaveLength(1);
  });

  it('si ya se publicó, el segundo toque seguido tampoco abre el turno; uno más tarde, sí', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'], now: NOW });
    let published = false;
    mockApi(
      adminApi({
        'GET /agenda': (_b, q) => {
          const a = adminAgendaFor(q);
          const asFree = (it) => (it.kind === 'hueco' ? { ...it, kind: 'libre', windowId: 'w9' } : it);
          if (published) for (const d of a.days) d.boxes.b1 = d.boxes.b1.map(asFree);
          return [200, a];
        },
        'POST /agenda/windows': (body) => {
          published = true;
          return [201, { window: { id: 'w9', ...body } }];
        },
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' }));
    const turn = await screen.findByRole('button', { name: 'Box 1 de 14:00 a 16:00: libre' });
    await user.click(turn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    vi.advanceTimersByTime(600);
    await user.click(turn);
    expect(screen.getByRole('dialog', { name: 'Box 1 · 14:00 a 16:00' })).toBeInTheDocument();
  });
});
