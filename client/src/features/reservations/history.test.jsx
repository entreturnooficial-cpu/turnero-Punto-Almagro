import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, tenantApi } from '../../test/fixtures.js';
import { addDays } from '../../shared/utils/format.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026 a las 10:00
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const next = reservation({ id: 'prox', date: '2026-12-10' });
/** Un turno que ya pasó, pagado entero. */
const done = (id, date, over) =>
  reservation({ id, date, fulfilled: true, upcoming: false, paid: 40000, balance: 0, ...over });
/** n turnos, uno por semana, del más nuevo (h1, martes 24/11/2026) al más viejo. */
const weekly = (n) =>
  Array.from({ length: n }, (_, i) =>
    done(`h${i + 1}`, addDays('2026-11-24', -7 * i), { service: `S${i + 1}` }),
  );

/** Abre Mis reservas con esas reservas. state.list se puede cambiar después: es lo que contesta la API. */
async function open(list, path = '/mis-reservas', over = {}) {
  const state = { list };
  const mine = vi.fn(() => [200, { reservations: state.list }]);
  mockApi(tenantApi({ 'GET /bookings/mine': mine, ...over }));
  const app = renderApp(path);
  await screen.findByRole('heading', { level: 1, name: 'Mis reservas' });
  return { ...app, state, mine, user: userEvent.setup() };
}
const title = () => screen.findByRole('heading', { name: /^Historial/ });
const rows = () => screen.queryAllByRole('button', { expanded: false }).concat(opened());
const opened = () => screen.queryAllByRole('button', { expanded: true });
const row = (name) => screen.findByRole('button', { name });
const more = () => screen.queryByRole('button', { name: /^Ver más/ });

describe('el historial, en renglones', () => {
  it('cada turno en un renglón: el día, dónde, a qué hora y cuánto', async () => {
    await open([next, ...weekly(2)]);
    expect(await title()).toHaveTextContent('Historial 2');
    expect(await row('Mar 24/11 Box 2 · 8 a 12 h $40.000')).toHaveAttribute('aria-expanded', 'false');
    expect(await row('Mar 17/11 Box 2 · 8 a 12 h $40.000')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1); // la tarjeta de la próxima, como siempre
    expect(more()).not.toBeInTheDocument();
  });

  it('al tocarlo se abre ahí mismo la tarjeta con todo, y al tocarlo otra vez se cierra', async () => {
    const { user } = await open(weekly(3));
    const second = await row(/^Mar 17\/11/);
    await user.click(second);
    expect(second).toHaveAttribute('aria-expanded', 'true');
    const card = screen.getByRole('article');
    expect(second.closest('li')).toContainElement(card);
    expect(document.getElementById(second.getAttribute('aria-controls'))).toContainElement(card);
    for (const text of ['Cumplida', 'S2', '$40.000 de $40.000'])
      expect(within(card).getByText(text)).toBeInTheDocument();
    await user.click(await row(/^Mar 24\/11/)); // se puede tener más de uno abierto
    expect(screen.getAllByRole('article')).toHaveLength(2);
    await user.click(second);
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(second).toHaveAttribute('aria-expanded', 'false');
    expect(second).not.toHaveAttribute('aria-controls');
  });

  it('de las canceladas y las vencidas dice eso en vez del monto; lo demás se ve al abrirla', async () => {
    const cancel = { rule: 'Cancelás con menos de 7 días de anticipación.', refund: 12000, refunded: false };
    const { user } = await open([
      done('c', '2026-11-28', { status: 'cancelada', fulfilled: false, paid: 12000, cancel }),
      done('v', '2026-11-27', { status: 'vencida', fulfilled: false, paid: 0 }),
      // Se le pasó el plazo recién: el sistema todavía no la marcó.
      done('p', '2026-11-26', {
        status: 'pendiente_pago',
        fulfilled: false,
        paid: 0,
        holdUntil: '2026-11-25T12:59:00Z',
      }),
    ]);
    await user.click(await row('Sáb 28/11 Box 2 · 8 a 12 h Cancelada'));
    expect(screen.getByRole('article')).toHaveTextContent(
      'Cancelás con menos de 7 días de anticipación. Devolución: $12.000 (en proceso).',
    );
    expect(await row('Vie 27/11 Box 2 · 8 a 12 h Vencida')).toBeInTheDocument();
    expect(await row('Jue 26/11 Box 2 · 8 a 12 h Vencida')).toBeInTheDocument();
  });

  it('los de otro año dicen de cuál, salvo que sean de hace poco', async () => {
    const t = await open([done('a', '2026-01-02'), done('b', '2025-12-30')]);
    expect(await row(/^Vie 2\/1 Box/)).toBeInTheDocument();
    expect(await row(/^Mar 30\/12\/25 Box/)).toBeInTheDocument();
    t.unmount();
    vi.setSystemTime(new Date('2027-01-05T13:00:00Z'));
    await open([done('a', '2026-12-29'), done('b', '2026-05-12')]);
    expect(await row(/^Mar 29\/12 Box/)).toBeInTheDocument();
    expect(await row(/^Mar 12\/5\/26 Box/)).toBeInTheDocument();
  });

  it('con cinco se ven todos; con más, los últimos cinco, y «Ver más» suma de a diez y dice cuántos quedan', async () => {
    const { user, state, qc } = await open(weekly(5));
    await title();
    expect(rows()).toHaveLength(5);
    expect(more()).not.toBeInTheDocument();
    state.list = weekly(26);
    await act(() => qc.invalidateQueries({ queryKey: ['reservations'] }));
    expect(await title()).toHaveTextContent('Historial 26');
    expect(rows()).toHaveLength(5);
    expect(more()).toHaveTextContent('Ver más · quedan 21');
    await user.click(more());
    expect(rows()).toHaveLength(15);
    // El foco sigue por el primero de los que aparecieron, también si «Ver más» ya no está.
    expect(document.activeElement).toBe(await row(/^Mar 20\/10/));
    await user.click(more());
    expect(rows()).toHaveLength(25);
    expect(more()).toHaveTextContent('Ver más · queda 1');
    await user.click(more());
    expect(rows()).toHaveLength(26);
    expect(more()).not.toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent('Mar 2/6');
  });

  it('si se trae de nuevo la lista, lo que se abrió y se agregó sigue igual', async () => {
    const { user, state, qc } = await open(weekly(8));
    await user.click(await screen.findByRole('button', { name: /^Ver más/ }));
    await user.click(await row(/^Mar 6\/10/));
    state.list = [done('nueva', '2026-11-25', { start: 300, end: 360 }), ...state.list];
    await act(() => qc.invalidateQueries({ queryKey: ['reservations'] }));
    expect(await row(/^Mié 25\/11/)).toBeInTheDocument();
    expect(rows()).toHaveLength(9);
    expect(opened()).toEqual([await row(/^Mar 6\/10/)]);
  });

  it('sin historial no dice nada', async () => {
    await open([next]);
    expect(await screen.findByRole('article')).toBeInTheDocument();
    expect(screen.queryByText(/Historial/)).not.toBeInTheDocument();
  });
});

describe('?turno=: el que llega desde un aviso o un mail', () => {
  let scrolled;
  beforeEach(() => {
    scrolled = [];
    Element.prototype.scrollIntoView = function scrollIntoView(how) {
      scrolled.push([this.id, how.behavior]);
    };
  });
  afterEach(() => {
    delete Element.prototype.scrollIntoView;
  });
  const lit = () => [...document.querySelectorAll('.res-card.lit')].map((el) => el.id);

  it('baja hasta esa reserva, la marca un momento y lo saca de la dirección', async () => {
    const { router } = await open(
      [next, reservation({ id: 'otra', date: '2026-12-17' })],
      '/mis-reservas?turno=otra&x=1',
    );
    await waitFor(() => expect(scrolled).toEqual([['turno-otra', 'auto']])); // sin movimiento, si no se sabe o pidió menos
    expect(lit()).toEqual(['turno-otra']);
    expect(document.getElementById('turno-otra')).toHaveFocus();
    await waitFor(() => expect(router.state.location.search).toBe('?x=1'));
    expect(router.state.historyAction).toBe('REPLACE'); // «atrás» no vuelve a saltar
    await waitFor(() => expect(lit()).toEqual([]), { timeout: 5000 });
    expect(scrolled).toHaveLength(1);
  }, 15_000);

  it('si está en el historial la abre, aunque no esté entre las primeras cinco', async () => {
    const { router } = await open([next, ...weekly(20)], '/mis-reservas?turno=h12');
    await waitFor(() => expect(scrolled).toEqual([['turno-h12', 'auto']]));
    expect(opened()).toEqual([await row(/^Mar 8\/9/)]);
    expect(rows()).toHaveLength(15);
    expect(lit()).toEqual(['turno-h12']);
    expect(more()).toHaveTextContent('Ver más · quedan 5');
    await act(() => router.navigate('/mis-reservas?turno=prox'));
    await waitFor(() => expect(lit()).toEqual(['turno-prox']));
    expect(opened()).toHaveLength(1); // se deja de marcar, pero queda abierta
  });

  it('con la página ya abierta pide la lista de nuevo: el aviso puede ser de un turno que recién se cargó', async () => {
    const { router, state, mine } = await open([next]);
    await screen.findByRole('article');
    expect(mine).toHaveBeenCalledTimes(1);
    state.list = [{ ...next, status: 'cancelada' }, reservation({ id: 'nueva', date: '2026-12-03' })];
    await act(() => router.navigate('/mis-reservas?turno=nueva'));
    await waitFor(() => expect(scrolled).toEqual([['turno-nueva', 'auto']]));
    expect(mine).toHaveBeenCalledTimes(2);
    // Y el aviso de que se canceló: la muestra en el historial, abierta.
    await act(() => router.navigate('/mis-reservas?turno=prox'));
    await waitFor(() => expect(scrolled.at(-1)).toEqual(['turno-prox', 'auto']));
    expect(opened()).toEqual([await row('Jue 10/12 Box 2 · 8 a 12 h Cancelada')]);
    // El mismo aviso, otra vez, después de cerrarla.
    await userEvent.setup().click(opened()[0]);
    await act(() => router.navigate('/mis-reservas?turno=prox'));
    await waitFor(() => expect(opened()).toHaveLength(1));
    expect(scrolled).toHaveLength(3);
  });

  it('si no está, no pasa nada', async () => {
    const { router } = await open([next, ...weekly(7)], '/mis-reservas?turno=de-otra');
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(scrolled).toEqual([]);
    expect(lit()).toEqual([]);
    expect(rows()).toHaveLength(5);
    expect(opened()).toEqual([]);
  });

  it('si no se puede traer la lista de nuevo, la busca en la que ya tenía', async () => {
    const { router, mine } = await open([next]);
    await screen.findByRole('article');
    mine.mockImplementation(() => [503, { error: { message: 'Ocurrió un error inesperado.' } }]);
    await act(() => router.navigate('/mis-reservas?turno=prox'));
    await waitFor(() => expect(scrolled).toEqual([['turno-prox', 'auto']]));
  });

  it('sin señal al llegar queda el error, sin pedir una y otra vez; al reintentar, va a ese turno', async () => {
    let up = false;
    const mine = vi.fn(() =>
      up ? [200, { reservations: [next] }] : [503, { error: { message: 'Ocurrió un error inesperado.' } }],
    );
    const { router, user } = await open([next], '/mis-reservas?turno=prox', { 'GET /bookings/mine': mine });
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    await act(() => new Promise((done) => setTimeout(done, 150)));
    expect(mine).toHaveBeenCalledTimes(1);
    up = true;
    await user.click(retry);
    await waitFor(() => expect(scrolled).toEqual([['turno-prox', 'auto']]));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('con animaciones, baja de a poco', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    await open([next], '/mis-reservas?turno=prox');
    await waitFor(() => expect(scrolled).toEqual([['turno-prox', 'smooth']]));
  });
});
