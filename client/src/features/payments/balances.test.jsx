import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi, detail, stats, tenants } from '../../test/admin-fixtures.js';

/*
 * Saldos pendientes por persona, y registrar juntos los que le pagaron en efectivo. "Hoy" es el miércoles 25/11/2026 a las
 * 10:00. Martín debe un turno que ya pasó y Laura, tres que vienen.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const [laura, martin] = tenants;
const debt = (id, tenant, date, over = {}) =>
  detail({
    id,
    tenant,
    date,
    box: { id: 'b2', name: 'Gabinete' },
    total: 60000,
    paid: 30000,
    balance: 30000,
    ...over,
  });
const DEBTS = [
  debt('m1', martin, '2026-11-24', { box: { id: 'b1', name: 'Consultorio' }, balance: 50000 }),
  debt('l1', laura, '2026-12-01'),
  debt('l2', laura, '2026-12-08', { balance: 20000 }),
  debt('l3', laura, '2026-12-15', { start: 510, end: 720 }),
];

/**
 * Abre Pagos con esos saldos. answer: qué contesta la API al registrar; si sale bien, esos turnos dejan de deberse. Devuelve
 * lo que se mandó (posts) y cómo cambiar lo que se debe.
 */
function open({ debts = DEBTS, answer = () => [200, { reservations: [], mailed: true }] } = {}) {
  let list = debts;
  let down = false;
  const posts = [];
  mockApi(
    adminApi({
      'GET /stats': () =>
        down ? [503, { error: { message: 'Sin servicio.' } }] : [200, stats({ balances: list })],
      'GET /refunds': () => [200, { refunds: [] }],
      'GET /bookings/l2': () => [200, { reservation: DEBTS[2] }],
      'POST /bookings/balances': (body) => {
        posts.push(body);
        const res = answer(posts.length);
        if (res[0] === 200) list = list.filter((r) => !body.items.some((x) => x.id === r.id));
        return res;
      },
    }),
  );
  const { qc } = renderApp('/admin/pagos');
  /** El pedido que se repite cada minuto. works: si contesta. */
  const everyMinute = (works = true) => {
    down = !works;
    return act(() => qc.refetchQueries({ queryKey: ['stats'] }));
  };
  return { user: userEvent.setup(), posts, setDebts: (next) => (list = next), everyMinute };
}
const of = async (name) => within(await screen.findByRole('article', { name }));
const actions = (group) =>
  group
    .getAllByRole('button')
    .slice(-2)
    .map((b) => b.textContent);
const ask = () => within(screen.getByRole('dialog', { name: 'Registrar el pago' }));

describe('saldos pendientes', () => {
  it('van por persona, primero la que tiene el turno más viejo, y cada turno abre su detalle', async () => {
    const { user } = open();
    const groups = await screen.findAllByRole('article');
    expect(groups.map((g) => within(g).getByRole('heading').textContent)).toEqual([
      'Martín Ruiz',
      'Laura Gómez',
    ]);
    expect(screen.getByRole('heading', { name: 'Saldos pendientes 4' })).toBeInTheDocument();
    expect(groups[0]).toHaveTextContent(
      /^Martín Ruiz\$50\.000Mar 24\/11, 8 a 12 h · Consultorio Ya pasó Registrar pago$/,
    );
    expect(groups[1]).toHaveTextContent(/^Laura Gómez\$80\.000/);
    expect(groups[1]).not.toHaveTextContent('Ya pasó');
    expect(
      within(groups[1]).getByRole('button', { name: 'Mar 15/12, 8:30 a 12 h · Gabinete $30.000' }),
    ).toBeInTheDocument();

    await user.click(
      within(groups[1]).getByRole('button', { name: 'Mar 8/12, 8 a 12 h · Gabinete $20.000' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' })).toBeInTheDocument();
  });

  it('arrancan sin marcar, y el botón dice lo que va a pasar', async () => {
    const { user } = open();
    const hers = await of('Laura Gómez');
    for (const box of hers.getAllByRole('checkbox')) expect(box).not.toBeChecked();
    expect(hers.getByRole('button', { name: 'Marcá los que te pagó' })).toBeDisabled();

    await user.click(hers.getByRole('checkbox', { name: 'Mar 8/12, 8 a 12 h · Gabinete, $20.000' }));
    expect(actions(hers)).toEqual(['Marcar los 3', 'Registrar 1 · $20.000']);
    await user.click(hers.getByRole('button', { name: 'Marcar los 3' }));
    expect(actions(hers)).toEqual(['Desmarcar los 3', 'Registrar los 3 juntos · $80.000']);
    await user.click(hers.getAllByRole('checkbox')[1]);
    expect(actions(hers)).toEqual(['Marcar los 3', 'Registrar 2 · $60.000']);
    await user.click(hers.getByRole('button', { name: 'Marcar los 3' }));
    await user.click(hers.getByRole('button', { name: 'Desmarcar los 3' }));
    expect(hers.getByRole('button', { name: 'Marcá los que te pagó' })).toBeDisabled();
    // Con un solo saldo no hay nada que marcar.
    expect((await of('Martín Ruiz')).queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

it('si la respuesta no llega, a los 20 segundos se puede cerrar; si llega después, no cierra la pregunta de otra persona', async () => {
  let arrive;
  const late = new Promise((done) => (arrive = () => done([200, { reservations: [], mailed: true }])));
  const { user } = open({ answer: () => late });
  await user.click((await of('Martín Ruiz')).getByRole('button', { name: 'Registrar pago' }));
  const hers = await of('Laura Gómez');
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
  const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
  fireEvent.click(ask().getByRole('button', { name: 'Registrar' }));
  await pass(19_000);
  expect(ask().getByRole('button', { name: 'Cerrar' })).toBeDisabled();
  await pass(1500);
  fireEvent.click(ask().getByRole('button', { name: 'Cerrar' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  fireEvent.click(hers.getByRole('button', { name: 'Marcar los 3' }));
  fireEvent.click(hers.getByRole('button', { name: 'Registrar los 3 juntos · $80.000' }));
  arrive();
  await pass(100);
  expect(screen.getByText(/^Registraste \$50\.000 de Martín Ruiz/)).toBeInTheDocument();
  expect(ask().getByText(/^¿Confirmás que Laura Gómez te pagó en efectivo/)).toBeInTheDocument();
  expect(ask().getByRole('button', { name: 'Registrar' })).toBeEnabled();
});

describe('mientras marca, la lista se actualiza sola', () => {
  it('no pierde lo marcado ni la pregunta abierta si se corta un rato, y no marca lo que aparece', async () => {
    const { user, setDebts, everyMinute } = open();
    const hers = await of('Laura Gómez');
    await user.click(hers.getByRole('button', { name: 'Marcar los 3' }));
    await everyMinute(false);
    expect(await screen.findByText('Sin servicio.')).toBeInTheDocument();
    await user.click(hers.getByRole('button', { name: 'Registrar los 3 juntos · $80.000' }));
    await everyMinute(false);
    expect(ask().getByRole('button', { name: 'Registrar' })).toBeEnabled();
    await user.click(ask().getByRole('button', { name: 'Volver' }));

    // Reservó otro con seña: ese todavía no lo pagó.
    setDebts([...DEBTS, debt('l4', laura, '2026-12-22')]);
    await everyMinute();
    expect(await hers.findByRole('checkbox', { name: /^Mar 22\/12/ })).not.toBeChecked();
    expect(screen.queryByText('Sin servicio.')).not.toBeInTheDocument();
    expect(actions(hers)).toEqual(['Marcar los 4', 'Registrar 3 · $80.000']);
  });
});

describe('registrar los que le pagó', () => {
  it('pregunta antes, los manda juntos con el saldo que se ve de cada uno y avisa', async () => {
    const { user, posts } = open();
    const hers = await of('Laura Gómez');
    await user.click(hers.getAllByRole('checkbox')[0]);
    await user.click(hers.getAllByRole('checkbox')[1]);
    await user.click(hers.getByRole('button', { name: 'Registrar 2 · $50.000' }));
    expect(ask().getByText(/^¿Confirmás/)).toHaveTextContent(
      '¿Confirmás que Laura Gómez te pagó en efectivo $50.000, por 2 turnos?',
    );
    expect(
      ask()
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Mar 1/12, 8 a 12 h · Gabinete$30.000', 'Mar 8/12, 8 a 12 h · Gabinete$20.000']);
    // Con Enter apretado no alcanza: la ventana no arranca parada en «Registrar».
    expect(screen.getByRole('dialog')).toHaveFocus();
    await user.click(ask().getByRole('button', { name: 'Volver' }));
    expect(posts).toEqual([]);

    await user.click(hers.getByRole('button', { name: 'Registrar 2 · $50.000' }));
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    expect(
      await screen.findByText('Registraste $50.000 de Laura Gómez. Se le avisó por mail.'),
    ).toBeInTheDocument();
    expect(posts).toEqual([
      {
        items: [
          { id: 'l1', amount: 30000 },
          { id: 'l2', amount: 20000 },
        ],
      },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Le queda uno solo: ese ya no se marca.
    await waitFor(() => expect(hers.queryByRole('checkbox')).not.toBeInTheDocument());
    expect(hers.getByRole('button', { name: 'Registrar pago' })).toBeEnabled();
  });

  it('con uno solo pregunta por ese, sin contar turnos', async () => {
    const { user, posts } = open();
    await user.click((await of('Martín Ruiz')).getByRole('button', { name: 'Registrar pago' }));
    expect(ask().getByText(/^¿Confirmás/)).toHaveTextContent(
      /^¿Confirmás que Martín Ruiz te pagó en efectivo \$50\.000\?$/,
    );
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(posts).toEqual([{ items: [{ id: 'm1', amount: 50000 }] }]));
    await waitFor(() =>
      expect(screen.queryByRole('article', { name: 'Martín Ruiz' })).not.toBeInTheDocument(),
    );
  });

  it('si el mail no salió, lo dice', async () => {
    const { user } = open({ answer: () => [200, { reservations: [], mailed: false }] });
    await user.click((await of('Martín Ruiz')).getByRole('button', { name: 'Registrar pago' }));
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    expect(
      await screen.findByText('Registraste $50.000 de Martín Ruiz, pero el mail no salió: avisale vos.'),
    ).toBeInTheDocument();
  });

  it('si algo cambió mientras miraba, lo dice, no deja insistir y al volver está la lista de ahora', async () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = seen; // jsdom no lo tiene: con muchos turnos, el aviso quedaba abajo de la lista
    const message = 'No se registró ninguno: el saldo del mar 8/12 ya está pagado. Volvé y revisá la lista.';
    const { user, posts, setDebts } = open({
      answer: (n) => (n === 1 ? [409, { error: { message } }] : [200, { mailed: true }]),
    });
    const hers = await of('Laura Gómez');
    await user.click(hers.getByRole('button', { name: 'Marcar los 3' }));
    await user.click(hers.getByRole('button', { name: /^Registrar los 3/ }));
    setDebts(DEBTS.filter((r) => r.id !== 'l2')); // Laura lo pagó recién por Mercado Pago
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(seen).toHaveBeenCalledTimes(1);
    delete Element.prototype.scrollIntoView;
    expect(ask().getByRole('button', { name: 'Registrar' })).toBeDisabled();

    await user.click(ask().getByRole('button', { name: 'Volver' }));
    await user.click(await hers.findByRole('button', { name: 'Registrar los 2 juntos · $60.000' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    await waitFor(() => expect(posts.at(-1).items.map((x) => x.id)).toEqual(['l1', 'l3']));
  });

  it('si se cortó la conexión, puede insistir desde ahí', async () => {
    const { user, posts } = open({
      answer: (n) => {
        if (n === 1) throw new TypeError('Failed to fetch');
        return [200, { reservations: [], mailed: true }];
      },
    });
    await user.click((await of('Martín Ruiz')).getByRole('button', { name: 'Registrar pago' }));
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^No pudimos conectarnos/);
    await user.click(ask().getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText(/^Registraste \$50\.000 de Martín Ruiz/)).toBeInTheDocument();
    expect(posts).toHaveLength(2);
  });

  it('mientras registra no se puede tocar otra vez ni cerrar', async () => {
    let finish;
    const wait = new Promise((done) => (finish = done));
    const { user, posts } = open({ answer: () => [200, { mailed: true }] });
    const slow = globalThis.fetch;
    vi.stubGlobal('fetch', async (...args) => {
      if (String(args[0]).endsWith('/bookings/balances')) await wait;
      return slow(...args);
    });
    await user.click((await of('Martín Ruiz')).getByRole('button', { name: 'Registrar pago' }));
    await user.dblClick(ask().getByRole('button', { name: 'Registrar' }));
    expect(ask().getByRole('button', { name: 'Registrar' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(ask().getByRole('button', { name: 'Cerrar' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    finish();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(posts).toHaveLength(1);
  });
});
