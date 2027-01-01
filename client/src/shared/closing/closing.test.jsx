import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, laura, reservation, settings, tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { isOn, phrasesOf } from './closing.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear(); // lo último que se vio de la página, con su cartel
});

const SUMMER = {
  text: 'Cerramos por vacaciones',
  from: '2027-01-04',
  to: '2027-01-23',
  back: '2027-01-25',
  bookable: true,
};
const say = (now, change, inviting = true) =>
  phrasesOf({ ...SUMMER, ...change }, { inviting, now }).join(' ');

describe('lo que dice el cartel de los días que cierra', () => {
  it('antes, qué días; mientras está cerrado, cuándo vuelve y si ya se puede reservar', () => {
    expect(say('2026-12-20')).toBe('Del lunes 4/1 al sábado 23/1. Volvemos el lunes 25/1.');
    expect(say('2027-01-04')).toBe('Volvemos el lunes 25/1. Ya podés reservar desde esa fecha.');
    expect(say('2027-01-04', { bookable: false })).toBe('Volvemos el lunes 25/1.');
    expect(say('2027-01-04', {}, false)).toBe('Volvemos el lunes 25/1.'); // a quien todavía no entró
    expect(say('2027-01-24', {}, false)).toBe('Volvemos mañana.');
  });

  it('un solo día, o sin saber cuándo vuelve', () => {
    const bridge = { from: '2027-02-08', to: '2027-02-08', back: '2027-02-10' };
    expect(say('2027-01-30', bridge)).toBe('El lunes 8/2. Volvemos el miércoles 10/2.');
    expect(say('2027-01-10', { back: null, bookable: false })).toBe('Hasta el sábado 23/1.');
    expect(say('2026-12-20', { back: null })).toBe('Del lunes 4/1 al sábado 23/1.');
  });

  it('se va el día que vuelve, aunque sea el último que quedó guardado en el navegador', () => {
    expect(isOn(null)).toBe(false);
    expect(isOn(undefined)).toBe(false); // lo guardó una versión de antes
    expect(isOn(SUMMER, '2027-01-24')).toBe(true);
    expect(isOn(SUMMER, '2027-01-25')).toBe(false);
    expect(isOn({ ...SUMMER, back: null }, '2027-01-23')).toBe(true);
    expect(isOn({ ...SUMMER, back: null }, '2027-01-24')).toBe(false);
  });
});

const branding = { url: '', color: '', logo: null, covers: [], whatsapp: '' };
const withNotice = (notice, routes = {}) =>
  tenantApi({ 'GET /public/branding': () => [200, { ...branding, notice }], ...routes });
const sign = () => document.querySelector('.closing-sign');
/** Lo que dice abajo del motivo. */
const phrases = () => sign()?.querySelector('p').textContent.trim();

describe('dónde se ve', () => {
  it.each(['/agenda', '/agenda/b1'])(
    'en %s, y a quien ya tiene turnos esos días le dice que siguen en pie',
    async (path) => {
      const mine = [
        reservation({ id: 'a', date: '2027-01-05' }),
        reservation({ id: 'b', date: '2027-01-12' }),
        reservation({ id: 'c', date: '2027-01-12', status: 'cancelada' }),
        reservation({ id: 'd', date: '2027-01-26' }),
      ];
      mockApi(withNotice(SUMMER, { 'GET /bookings/mine': () => [200, { reservations: mine }] }));
      renderApp(path);
      expect(await screen.findByText('Cerramos por vacaciones')).toBeInTheDocument();
      await waitFor(() =>
        expect(phrases()).toBe(
          'Del lunes 4/1 al sábado 23/1. Volvemos el lunes 25/1. Tus 2 turnos del martes 5/1 y martes 12/1 siguen en pie.',
        ),
      );
    },
  );

  it('con un turno lo nombra, y con muchos días no los cuenta uno por uno', async () => {
    const on = (dates) => dates.map((date, i) => reservation({ id: `r${i}`, date }));
    let mine = on(['2027-01-05']);
    mockApi(withNotice(SUMMER, { 'GET /bookings/mine': () => [200, { reservations: mine }] }));
    const first = renderApp('/agenda');
    expect(await screen.findByText('Tu turno del martes 5/1 sigue en pie.')).toBeInTheDocument();
    first.unmount();
    mine = on(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-08']);
    renderApp('/agenda');
    expect(await screen.findByText('Tus 5 turnos de esos días siguen en pie.')).toBeInTheDocument();
  });

  it('cuenta los turnos hasta el día que vuelven, y no el que ya terminó', async () => {
    vi.setSystemTime(new Date('2027-01-05T18:00:00Z')); // martes 5/1 a las 15
    const mine = ['2027-01-05', '2027-01-27', '2027-02-01'].map((date) => reservation({ id: date, date }));
    const longer = { ...SUMMER, back: '2027-02-01' }; // después del 23/1 cerró otros días
    mockApi(withNotice(longer, { 'GET /bookings/mine': () => [200, { reservations: mine }] }));
    renderApp('/agenda');
    expect(await screen.findByText('Tu turno del miércoles 27/1 sigue en pie.')).toBeInTheDocument();
  });

  it('no invita a reservar si todavía no se puede cobrar', async () => {
    vi.setSystemTime(new Date('2027-01-05T18:00:00Z'));
    const none = { 'GET /bookings/mine': () => [200, { reservations: [] }] };
    mockApi(withNotice(SUMMER, none));
    const first = renderApp('/agenda');
    await waitFor(() => expect(phrases()).toBe('Volvemos el lunes 25/1. Ya podés reservar desde esa fecha.'));
    first.unmount();
    mockApi(
      withNotice(SUMMER, {
        ...none,
        'GET /settings': () => [200, { settings: { ...settings, canCharge: false } }],
      }),
    );
    renderApp('/agenda');
    await waitFor(() => expect(phrases()).toBe('Volvemos el lunes 25/1.'));
  });

  it('en la entrada, y a quien espera que aprueben su cuenta', async () => {
    mockApi(withNotice(SUMMER, { 'GET /auth/session': () => [200, { user: null }] }));
    const entrance = renderApp('/ingresar');
    const words = 'Del lunes 4/1 al sábado 23/1. Volvemos el lunes 25/1.';
    await waitFor(() => expect(phrases()).toBe(words));
    entrance.unmount();
    const waiting = { ...laura, status: 'pendiente' };
    const fetch = mockApi(withNotice(SUMMER, { 'GET /auth/session': () => [200, { user: waiting }] }));
    renderApp('/cuenta');
    expect(await screen.findByRole('heading', { name: 'Tu solicitud está en revisión' })).toBeInTheDocument();
    await waitFor(() => expect(phrases()).toBe(words));
    expect(fetch.mock.calls.some(([url]) => url.endsWith('/bookings/mine'))).toBe(false); // todavía no tiene turnos
  });

  it('sin cartel, en otra sección o en el panel de la administradora, no', async () => {
    mockApi(withNotice(null));
    const none = renderApp('/agenda');
    await screen.findByRole('heading', { level: 1, name: /Dónde vas a atender/ });
    expect(sign()).toBeNull();
    none.unmount();
    /** Con el cartel ya en la página: recién ahí dice algo que no se lo vea. */
    const arrived = () => waitFor(() => expect(localStorage.getItem('onzari-marca')).toContain(SUMMER.text));
    mockApi(withNotice(SUMMER));
    for (const [path, name] of [
      ['/reglamento', 'Consultorios y reglamento'],
      ['/mis-reservas', 'Mis reservas'],
      ['/equipos', /Equipos/],
    ]) {
      localStorage.clear();
      const other = renderApp(path);
      await screen.findByRole('heading', { level: 1, name });
      await arrived();
      expect(sign()).toBeNull();
      other.unmount();
    }
    localStorage.clear();
    mockApi(adminApi({ 'GET /public/branding': () => [200, { ...branding, notice: SUMMER }] }));
    renderApp('/admin/agenda');
    await screen.findByRole('heading', { level: 1, name: /Cuál querés ver/ });
    await arrived();
    expect(sign()).toBeNull();
  });

  it('con la página abierta, se va cuando llega el día', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2027-01-25T02:58:00Z')); // domingo 24, 23:58 en Argentina
    mockApi(withNotice(SUMMER));
    renderApp('/agenda');
    expect(await screen.findByText('Volvemos mañana.')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000));
    expect(sign()).toBeNull();
  });
});

describe('un día cerrado en la agenda', () => {
  /** La agenda con un día cerrado el jueves 26/11. */
  const closed = (closedReason, items = []) =>
    withNotice(null, {
      'GET /agenda': (_b, q) => [
        200,
        {
          from: q.get('from'),
          to: q.get('to'),
          today: '2026-11-25',
          boxes: [{ id: 'b1', name: 'Box 1', desc: '' }],
          days: [{ date: '2026-11-26', open: false, closedReason, boxes: { b1: items } }],
        },
      ],
    });
  const mine = {
    kind: 'reserva',
    mine: true,
    start: 480,
    end: 720,
    reservation: { id: 'r1', status: 'confirmada' },
  };
  const openDay = () => renderApp('/agenda/b1?dia=2026-11-26&vista=dia');

  it('dice por qué: el cartel que puso ella, o qué feriado es', async () => {
    mockApi(closed('Cerramos por vacaciones'));
    const first = openDay();
    const box = (await screen.findByText('Este día está cerrado.')).closest('.tl-empty');
    expect(within(box).getByText('Cerramos por vacaciones')).toBeInTheDocument();
    first.unmount();
    mockApi(closed('Cerrado'));
    openDay();
    await screen.findByText('Este día está cerrado.');
    expect(screen.queryByText('Cerrado', { selector: 'p' })).not.toBeInTheDocument();
  });

  it.each([
    ['Cerramos por vacaciones', 'Cerramos por vacaciones. Solo'],
    ['¡Felices fiestas!', '¡Felices fiestas! Solo'],
    ['Feriado: Navidad', 'Feriado: Navidad. Solo'],
  ])('con un turno reservado de antes, avisa que es lo único: %s', async (reason, text) => {
    mockApi(closed(reason, [mine]));
    openDay();
    expect(await screen.findByText(`${text} se atienden los horarios que figuran acá.`)).toBeInTheDocument();
  });
});
