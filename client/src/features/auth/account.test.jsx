import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, laura, tenantApi } from '../../test/fixtures.js';
import { adminApi, yanina } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ADDRESS = 'Domicilio fiscal (sale en tu factura)';
const full = { ...laura, phone: '11 5555-0001', address: 'Calle 1, CABA' };
const failed = (status, message) => [status, { error: { code: 'X', message } }];

/** Abre «Tu cuenta» con esa persona adentro. db.user es lo que tiene guardado el servidor: cambia con cada PATCH. */
async function open({ user: who = full, path = '/mis-reservas', ...over } = {}) {
  const db = { user: who };
  const base = who.role === 'admin' ? adminApi : tenantApi;
  const fetch = mockApi(
    base({
      'GET /auth/session': () => [200, { user: db.user }],
      'PATCH /auth/me': (patch) => [200, { user: (db.user = { ...db.user, ...patch }) }],
      'POST /auth/password': () => [200, { user: db.user }],
      ...over,
    }),
  );
  const app = renderApp(path);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Tu cuenta' }));
  const box = within(screen.getByRole('dialog', { name: 'Tu cuenta' }));
  const sent = (method, url) =>
    fetch.mock.calls
      .filter(([u, o]) => o.method === method && u.endsWith(url))
      .map(([, o]) => JSON.parse(o.body));
  const write = async (label, text) => {
    await user.clear(box.getByLabelText(label));
    await user.type(box.getByLabelText(label), text);
  };
  const press = (name) => user.click(box.getByRole('button', { name }));
  return { ...app, db, fetch, user, box, sent, write, press };
}

describe('«Tu cuenta»: el teléfono y el domicilio fiscal', () => {
  const save = (box) => box.getByRole('button', { name: 'Guardar' });
  const patches = (x) => x.sent('PATCH', '/auth/me');

  it('los ve, cambia uno y queda guardado ahí mismo: no se recarga nada ni sale de donde estaba', async () => {
    const x = await open();
    expect(x.box.getByLabelText('Teléfono')).toHaveValue('11 5555-0001');
    expect(x.box.getByLabelText(ADDRESS)).toHaveValue('Calle 1, CABA');
    expect(save(x.box)).toBeDisabled();
    const before = x.fetch.mock.calls.filter(([url]) => url.endsWith('/bookings/mine')).length;
    await x.write('Teléfono', ' 11 4444-7777 ');
    await x.press('Guardar');
    expect(await screen.findByText('Listo: guardamos tus datos.')).toBeInTheDocument();
    expect(patches(x)).toEqual([{ phone: '11 4444-7777' }]); // solo lo que cambió
    expect(x.qc.getQueryData(['session'])).toMatchObject({ phone: '11 4444-7777', address: 'Calle 1, CABA' });
    expect(save(x.box)).toBeDisabled();
    expect(x.box.getByLabelText('Teléfono')).toHaveValue('11 4444-7777');
    expect(x.fetch.mock.calls.filter(([url]) => url.endsWith('/bookings/mine'))).toHaveLength(before);
    expect(x.router.state.location.pathname).toBe('/mis-reservas');
  });

  it('dice qué está mal y no lo manda', async () => {
    const x = await open();
    await x.write('Teléfono', '4444-777');
    await x.press('Guardar');
    expect(x.box.getByRole('alert')).toHaveTextContent(
      'Revisá el teléfono: tiene que tener al menos 8 números.',
    );
    expect(x.box.getByLabelText('Teléfono')).toHaveFocus();
    await x.write('Teléfono', '11 5555-0001');
    expect(x.box.queryByRole('alert')).not.toBeInTheDocument();
    await x.user.clear(x.box.getByLabelText(ADDRESS));
    await x.press('Guardar');
    expect(x.box.getByRole('alert')).toHaveTextContent(/pero no dejar vacío/);
    expect(x.box.getByLabelText(ADDRESS)).toHaveFocus();
    expect(patches(x)).toEqual([]);
  });

  it('sin domicilio cargado puede cambiar el teléfono solo', async () => {
    const x = await open({ user: { ...full, address: '' } });
    await x.write('Teléfono', '11 4444-7777');
    await x.press('Guardar');
    await waitFor(() => expect(patches(x)).toEqual([{ phone: '11 4444-7777' }]));
  });

  it('también con la cuenta pendiente', async () => {
    const x = await open({ user: { ...laura, status: 'pendiente' }, path: '/cuenta' });
    await x.write(ADDRESS, 'Calle 2');
    await x.press('Guardar');
    await waitFor(() => expect(patches(x)).toEqual([{ address: 'Calle 2' }]));
    expect(screen.getByText('Tu solicitud está en revisión')).toBeInTheDocument();
  });

  it('si lo corrigió la administradora, al abrirla se ve lo nuevo, sin pisar lo que ya había escrito', async () => {
    let answer;
    const x = await open({ user: full });
    await x.press('Cerrar');
    const fetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, o) =>
      url.endsWith('/auth/session')
        ? new Promise((done) => (answer = () => done(fetch(url, o))))
        : fetch(url, o),
    );
    x.db.user = { ...full, phone: '11 9999-9999', address: 'Calle 9' }; // los dos, desde el panel
    await x.user.click(screen.getByRole('button', { name: 'Tu cuenta' }));
    const box = within(screen.getByRole('dialog', { name: 'Tu cuenta' }));
    await x.user.type(box.getByLabelText(ADDRESS), ' (piso 3)');
    await act(async () => answer());
    await waitFor(() => expect(box.getByLabelText('Teléfono')).toHaveValue('11 9999-9999'));
    expect(box.getByLabelText(ADDRESS)).toHaveValue('Calle 1, CABA (piso 3)');
    await x.user.click(save(box));
    await waitFor(() => expect(patches(x)).toEqual([{ address: 'Calle 1, CABA (piso 3)' }]));
  });

  it('si no se pudo, lo dice hasta que lo corrige; si ya la había cerrado, en un aviso', async () => {
    let answer = () => failed(500, 'Ocurrió un error inesperado.');
    const x = await open({ 'PATCH /auth/me': () => answer() });
    await x.write('Teléfono', '11 4444-7777');
    await x.press('Guardar');
    expect(await x.box.findByRole('alert')).toHaveTextContent('Ocurrió un error inesperado.');
    await x.user.type(x.box.getByLabelText('Teléfono'), '1');
    expect(x.box.queryByRole('alert')).not.toBeInTheDocument();
    let finish;
    answer = () => new Promise((done) => (finish = () => done(failed(500, 'Ocurrió un error inesperado.'))));
    await x.press('Guardar');
    await x.press('Cerrar');
    await act(async () => finish());
    expect((await screen.findByText('Ocurrió un error inesperado.')).closest('.toast')).toHaveClass('error');
  });

  it('la administradora no los tiene: son de las profesionales', async () => {
    const { box } = await open({ user: yanina, path: '/admin/pagos' });
    expect(box.queryByLabelText('Teléfono')).not.toBeInTheDocument();
    expect(box.queryByLabelText(ADDRESS)).not.toBeInTheDocument();
    expect(box.getByRole('button', { name: /^Cambiarla/ })).toBeEnabled();
  });

  it('en «Verla como profesional» se ven, pero no se cambia nada', async () => {
    const { box } = await open({ user: { ...laura, preview: true } });
    for (const label of ['Teléfono', ADDRESS]) expect(box.getByLabelText(label)).toBeDisabled();
    for (const name of ['Guardar', /^Cambiarla/]) expect(box.getByRole('button', { name })).toBeDisabled();
  });
});

describe('«Tu cuenta»: la contraseña', () => {
  const NOW_PASS = 'Contraseña actual';
  const NEW_PASS = 'Contraseña nueva';
  const SAVE = 'Guardar la contraseña';
  const changes = (x) => x.sent('POST', '/auth/password');
  async function openForm(over) {
    const x = await open(over);
    await x.press(/^Cambiarla/);
    const fill = async (current, password) => {
      await x.write(NOW_PASS, current);
      await x.write(NEW_PASS, password);
      await x.press(SAVE);
    };
    return { ...x, fill };
  }

  it('se cambia ahí mismo, con la de ahora y la nueva, y sigue adentro', async () => {
    const x = await openForm();
    expect(x.box.getByLabelText(NOW_PASS)).toHaveFocus();
    expect(x.box.getByLabelText(NEW_PASS)).toHaveAccessibleDescription('Al menos 8 caracteres.');
    // Para que el navegador actualice la que tenía guardada de esta cuenta.
    expect(x.box.getByLabelText(NOW_PASS)).toHaveAttribute('autocomplete', 'current-password');
    expect(x.box.getByLabelText(NEW_PASS)).toHaveAttribute('autocomplete', 'new-password');
    expect(document.querySelector('.account-pass input[autocomplete=username]')).toHaveValue(laura.email);
    await x.fill(' demo 1234 ', ' la nueva 1 '); // tal cual, con sus espacios
    expect(await screen.findByText('Listo: tu contraseña quedó cambiada.')).toBeInTheDocument();
    expect(changes(x)).toEqual([{ current: ' demo 1234 ', password: ' la nueva 1 ' }]);
    expect(x.box.queryByLabelText(NOW_PASS)).not.toBeInTheDocument();
    expect(x.box.getByRole('button', { name: /^Cambiarla/ })).toHaveFocus();
    expect(x.router.state.location.pathname).toBe('/mis-reservas');
    expect(x.qc.getQueryData(['session'])).toMatchObject({ email: laura.email });
  });

  it('mientras la cambia no está «Salir»: no lo toca creyendo que la guarda', async () => {
    const x = await open();
    const exit = () => x.box.queryByRole('button', { name: 'Salir' });
    expect(exit()).toBeInTheDocument();
    await x.press(/^Cambiarla/);
    expect(exit()).not.toBeInTheDocument();
    await x.press('Cancelar');
    expect(exit()).toBeInTheDocument();
    // Si cierra la ventana con eso abierto, la próxima vez empieza como siempre.
    await x.press(/^Cambiarla/);
    await x.press('Cerrar');
    await x.user.click(screen.getByRole('button', { name: 'Tu cuenta' }));
    const again = within(screen.getByRole('dialog', { name: 'Tu cuenta' }));
    expect(again.getByRole('button', { name: 'Salir' })).toBeInTheDocument();
    expect(again.queryByLabelText(NOW_PASS)).not.toBeInTheDocument();
  });

  it.each([
    ['la profesional', {}],
    ['la administradora', { user: yanina, path: '/admin/pagos' }],
  ])('«Salir» no es el botón que resalta: abajo de todo parece que guarda (%s)', async (_who, who) => {
    const { box } = await open(who);
    expect(box.getByRole('button', { name: 'Salir' })).not.toHaveClass('btn-primary');
  });

  it('también la administradora', async () => {
    const x = await openForm({ user: yanina, path: '/admin/pagos' });
    await x.fill('demo1234', 'otraClave123');
    expect(await screen.findByText('Listo: tu contraseña quedó cambiada.')).toBeInTheDocument();
    expect(x.router.state.location.pathname).toBe('/admin/pagos');
  });

  it('si la actual no es esa, lo dice y sigue adentro para probar de nuevo', async () => {
    const x = await openForm({
      'POST /auth/password': ({ current }) =>
        current === 'demo1234' ? [200, { user: full }] : failed(400, 'La contraseña actual no es esa.'),
    });
    await x.fill('no-me-acuerdo', 'otraClave123');
    expect(await x.box.findByRole('alert')).toHaveTextContent('La contraseña actual no es esa.');
    expect(x.box.getByLabelText(NOW_PASS)).toHaveFocus();
    expect(x.box.getByLabelText(NOW_PASS)).toBeInvalid();
    await x.write(NOW_PASS, 'demo1234');
    await x.press(SAVE);
    expect(await screen.findByText('Listo: tu contraseña quedó cambiada.')).toBeInTheDocument();
  });

  it('antes de mandarla revisa lo que puede', async () => {
    const x = await openForm();
    for (const [current, password, message, label] of [
      [null, 'otraClave123', 'Ingresá tu contraseña actual.', NOW_PASS],
      ['demo1234', 'corta', 'La contraseña nueva tiene que tener al menos 8 caracteres.', NEW_PASS],
      ['demo1234', 'demo1234', 'La contraseña nueva tiene que ser distinta de la actual.', NEW_PASS],
    ]) {
      if (current) await x.write(NOW_PASS, current);
      await x.write(NEW_PASS, password);
      await x.press(SAVE);
      expect(x.box.getByRole('alert')).toHaveTextContent(message);
      expect(x.box.getByLabelText(label)).toHaveFocus();
    }
    expect(changes(x)).toEqual([]);
  });

  it('«Cancelar» la cierra sin cambiar nada, y al abrirla de nuevo está vacía', async () => {
    const x = await openForm();
    await x.write(NOW_PASS, 'demo1234');
    await x.press('Cancelar');
    expect(x.box.queryByLabelText(NOW_PASS)).not.toBeInTheDocument();
    expect(x.box.getByRole('button', { name: /^Cambiarla/ })).toHaveFocus();
    await x.press(/^Cambiarla/);
    expect(x.box.getByLabelText(NOW_PASS)).toHaveValue('');
    expect(changes(x)).toEqual([]);
  });

  const NO_ANSWER = /^No tuvimos respuesta\..*usá la contraseña nueva/;
  it('si se corta la conexión, avisa que puede haber quedado cambiada y cómo entrar', async () => {
    let answer = () => {
      throw new TypeError('Failed to fetch');
    };
    const x = await openForm({ 'POST /auth/password': () => answer() });
    await x.fill('demo1234', 'otraClave123');
    expect(await x.box.findByRole('alert')).toHaveTextContent(NO_ANSWER);
    answer = () => failed(502, 'Bad gateway');
    await x.press(SAVE);
    await waitFor(() => expect(changes(x)).toHaveLength(2));
    expect(await x.box.findByRole('alert')).toHaveTextContent(NO_ANSWER);
    answer = () => failed(429, 'Demasiados intentos. Esperá unos minutos y probá de nuevo.');
    await x.press(SAVE);
    expect(await x.box.findByText(/^Demasiados intentos/)).toBeInTheDocument();
    expect(x.box.getAllByRole('alert')).toHaveLength(1);
  });

  it('si se corta cuando ya había cerrado la ventana, lo dice en un aviso', async () => {
    let cut;
    const x = await openForm({
      'POST /auth/password': () =>
        new Promise((_, fail) => (cut = () => fail(new TypeError('Failed to fetch')))),
    });
    await x.fill('demo1234', 'otraClave123');
    await x.press('Cerrar');
    await act(async () => cut());
    expect(await screen.findByText(NO_ANSWER)).toBeInTheDocument();
  });

  it('si no se acuerda la actual, pide el link por mail sin tener que salir', async () => {
    let answer = () => failed(429, 'Demasiados intentos. Esperá unos minutos y probá de nuevo.');
    const x = await openForm({ 'POST /auth/forgot': () => answer() });
    await x.press('Mandarme un link por mail');
    expect(await x.box.findByRole('alert')).toHaveTextContent('Demasiados intentos.');
    answer = () => [200, { message: 'ok' }];
    await x.press('Mandarme un link por mail');
    expect(await x.box.findByRole('status')).toHaveTextContent(
      `Te mandamos un mail a ${laura.email} con un link para elegir otra. Vence en 1 hora.`,
    );
    expect(x.sent('POST', '/auth/forgot')).toEqual([{ email: laura.email }, { email: laura.email }]);
    expect(x.router.state.location.pathname).toBe('/mis-reservas');
  });
});
