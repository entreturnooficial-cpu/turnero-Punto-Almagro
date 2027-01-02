import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, TODAY } from '../../test/fixtures.js';
import { adminApi, adminAgendaFor } from '../../test/admin-fixtures.js';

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

/** La agenda con el uso propio del Box 1 como bloqueo semanal. */
function weeklyAgenda(q) {
  const a = adminAgendaFor(q);
  for (const d of a.days) {
    if (d.date !== TODAY) continue;
    d.boxes.b1 = d.boxes.b1.map((it) => (it.kind === 'bloqueo' ? { ...it, recurring: true } : it));
  }
  return a;
}

describe('bloqueos semanales y de varios boxes', () => {
  it('bloquea varios boxes todas las semanas', async () => {
    const fetch = mockApi(
      adminApi({
        'POST /agenda/blocks': () => [
          201,
          { block: { id: 'k9' }, blocks: [{ id: 'k9' }, { id: 'k10' }], removedWindows: [] },
        ],
        'POST /agenda/windows': (body) => [201, { window: { id: 'w9', ...body } }],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Lo uso yo' }));
    const form = screen.getByRole('dialog', { name: 'Bloquear horario' });
    await user.click(within(form).getByRole('checkbox', { name: 'Box 2' }));
    await user.click(within(form).getByRole('checkbox', { name: /Repetir todas las semanas/ }));
    await user.click(within(form).getByRole('button', { name: 'Bloquear' }));
    expect(
      await screen.findByText('Horario bloqueado en Box 1 y Box 2, todas las semanas.'),
    ).toBeInTheDocument();
    expect(JSON.parse(calls(fetch, 'POST', '/agenda/blocks')[0][1].body)).toMatchObject({
      boxIds: ['b1', 'b2'],
      weekly: true,
    });
  });

  it('mientras se guarda no se cierra: si fallaba, no se enteraba', async () => {
    let finish;
    mockApi(
      adminApi({
        'POST /agenda/blocks': () =>
          new Promise((done) => {
            finish = () => done([409, { error: { code: 'CONFLICT', message: 'Ahí ya hay una reserva.' } }]);
          }),
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Lo uso yo' }));
    const form = within(screen.getByRole('dialog', { name: 'Bloquear horario' }));
    await user.click(form.getByRole('button', { name: 'Bloquear' }));
    for (const name of ['Cerrar', 'Cancelar']) expect(form.getByRole('button', { name })).toBeDisabled();
    await user.keyboard('{Escape}');
    finish();
    expect(await form.findByRole('alert')).toHaveTextContent('Ahí ya hay una reserva.');
    expect(form.getByRole('button', { name: 'Cancelar' })).toBeEnabled();
  });

  it('de un bloqueo semanal se puede liberar solo ese día', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /agenda': (_b, q) => [200, weeklyAgenda(q)],
        'DELETE /agenda/blocks/k1': () => [200, { restoredWindows: [] }],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /uso propio/ }));
    const dialog = screen.getByRole('dialog', { name: 'Uso propio · Box 1' });
    expect(within(dialog).getByText('Se repite todas las semanas.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Liberar solo este día' }));
    expect(await screen.findByText(/Liberaste ese día/)).toBeInTheDocument();
    const url = calls(fetch, 'DELETE', '/agenda/blocks/k1')[0][0];
    expect(url).toContain('scope=day');
    expect(url).toContain(`date=${TODAY}`);
  });
});
