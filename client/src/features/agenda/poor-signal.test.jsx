import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

/* Con poca señal: lo que se pidió ya está hecho, pero la agenda nueva todavía no llegó. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lo que se pida ahí de ahora en más no contesta hasta que se llame a lo que devuelve. */
function hold(path) {
  const answer = globalThis.fetch;
  let finish;
  const wait = new Promise((done) => (finish = done));
  vi.stubGlobal('fetch', async (url, options) => {
    if (url.split('?')[0].endsWith(path)) await wait;
    return answer(url, options);
  });
  return finish;
}
const sent = (fetch, method, path) =>
  fetch.mock.calls.filter(([url, o]) => o.method === method && url.split('?')[0].endsWith(path));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

describe('después de bloquear un horario', () => {
  /** Bloquea de 8 a 12 en esos consultorios (marca los que no estaban), con la agenda nueva en camino. */
  async function block(path, ...others) {
    const fetch = mockApi(
      adminApi({ 'POST /agenda/blocks': (body) => [201, { block: { id: 'k9', ...body } }] }),
    );
    const { router } = renderApp(path);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Lo uso yo' }));
    const form = within(screen.getByRole('dialog', { name: 'Bloquear horario' }));
    for (const name of others) await user.click(form.getByRole('checkbox', { name }));
    const arrive = hold('/agenda');
    await user.click(form.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByText(/^Horario bloqueado en/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    return { user, router, arrive, fetch };
  }

  it('la ventana se va enseguida, y cuando llega la agenda ofrece publicar lo que quedó libre', async () => {
    const { arrive } = await block('/admin/agenda/todos');
    arrive();
    expect(await screen.findByRole('dialog', { name: 'Horario bloqueado' })).toBeInTheDocument();
  });

  it('si mientras tanto abrió otra ventana, no se la pisa', async () => {
    const { user, arrive } = await block('/admin/agenda/todos');
    await user.click(screen.getByRole('button', { name: 'Publicar horario' }));
    arrive();
    await pause(100);
    expect(screen.getByRole('dialog', { name: 'Publicar horario libre' })).toBeInTheDocument();
  });

  it('si se fue a otra pantalla, tampoco la trae de vuelta a la del consultorio que bloqueó', async () => {
    const { router, arrive } = await block('/admin/agenda/b2', 'Box 2', 'Box 1');
    router.navigate('/admin/pagos');
    await screen.findByRole('heading', { level: 1, name: 'Pagos' });
    arrive();
    await pause(100);
    expect(router.state.location.pathname).toBe('/admin/pagos');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

it('«Publicar» en un rato que ya publicó no hace nada mientras llega la agenda', async () => {
  const fetch = mockApi(
    adminApi({ 'POST /agenda/windows': (body) => [201, { window: { id: 'w9', ...body } }] }),
  );
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  const publish = await screen.findByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' });
  hold('/agenda');
  await user.click(publish);
  expect(await screen.findByText(/^Publicado: 14:00 a 16:00/)).toBeInTheDocument();
  await pause(600); // más que dos toques seguidos
  await user.click(publish);
  expect(sent(fetch, 'POST', '/agenda/windows')).toHaveLength(1);
});

it('si se cortó al publicar, el toque siguiente lo publica: no espera a que llegue la agenda', async () => {
  let down = true;
  mockApi(
    adminApi({
      'POST /agenda/windows': (body) =>
        down ? [500, { error: { message: 'Se cortó.' } }] : [201, { window: { id: 'w9', ...body } }],
    }),
  );
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  const publish = await screen.findByRole('button', { name: 'Publicar Box 1 de 14:00 a 16:00' });
  hold('/agenda');
  await user.click(publish);
  expect(await screen.findByText('Se cortó.')).toBeInTheDocument();
  down = false;
  await user.click(publish);
  expect(await screen.findByText(/^Publicado: 14:00 a 16:00/)).toBeInTheDocument();
});

it('el mismo error dos veces seguidas se lleva las dos a la vista', async () => {
  const show = vi.fn();
  window.HTMLElement.prototype.scrollIntoView = show;
  mockApi(adminApi());
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  await screen.findByRole('button', { name: /uso propio/ });
  await user.click(screen.getByRole('button', { name: 'Lo uso yo' }));
  const form = within(screen.getByRole('dialog', { name: 'Bloquear horario' }));
  await user.click(form.getByRole('checkbox', { name: 'Box 1' })); // ninguno marcado
  for (const time of [1, 2]) {
    await user.click(form.getByRole('button', { name: 'Bloquear' }));
    expect(form.getByRole('alert')).toHaveTextContent('Elegí al menos un consultorio.');
    expect(show.mock.contexts.filter((el) => el.matches('.form-error'))).toHaveLength(time);
  }
  delete window.HTMLElement.prototype.scrollIntoView;
});

it('con Enter dos veces en «Lo uso yo» no se bloquea nada sin llegar a leer', async () => {
  const fetch = mockApi(adminApi());
  renderApp('/admin/agenda/todos');
  await screen.findByRole('button', { name: /uso propio/ }); // hasta que carga, está apagado
  screen.getByRole('button', { name: 'Lo uso yo' }).focus();
  await userEvent.setup().keyboard('{Enter}{Enter}');
  expect(screen.getByRole('dialog', { name: 'Bloquear horario' })).toHaveFocus();
  expect(sent(fetch, 'POST', '/agenda/blocks')).toHaveLength(0);
});

it.each([
  ['un horario suyo', /uso propio/, /^Liberar horario/, '/agenda/blocks/k1'],
  ['uno publicado', 'Box 2 de 08:00 a 10:00: libre', /^Quitar publicación/, '/agenda/windows/w1'],
])('mientras saca %s la ventana no se cierra, y si falla lo dice', async (_what, slot, action, path) => {
  let fail;
  mockApi(
    adminApi({
      [`DELETE ${path}`]: () =>
        new Promise((done) => (fail = () => done([500, { error: { message: 'Se cortó.' } }]))),
    }),
  );
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: slot }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: action }));
  for (const button of dialog.getAllByRole('button')) expect(button).toBeDisabled();
  await user.keyboard('{Escape}');
  fail();
  expect(await dialog.findByRole('alert')).toHaveTextContent('Se cortó.');
});

it('«Avisame si se libera» se cierra apenas queda anotada', async () => {
  mockApi(tenantApi({ 'POST /waitlist/toggle': () => [200, { waiting: true, count: 1 }] }));
  renderApp('/agenda/b1?vista=semana');
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', {
      name: /^Box 1 el Viernes 27 de noviembre de 12:00 a 16:00: ocupado/,
    }),
  );
  hold('/agenda');
  await user.click(screen.getByRole('button', { name: 'Avisame si se libera' }));
  expect(await screen.findByText('Listo: te avisamos si se libera.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
