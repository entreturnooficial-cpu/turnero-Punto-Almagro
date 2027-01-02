import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, laura, reservation, tenantApi } from '../../test/fixtures.js';
import { downloadInvoicePdf } from './api/invoices.api.js';

vi.mock('./api/invoices.api.js', async (original) => ({
  ...(await original()),
  downloadInvoicePdf: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  downloadInvoicePdf.mockReset().mockResolvedValue(undefined);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  delete Element.prototype.scrollIntoView;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const october = {
  id: 'f2',
  from: '2026-10-01',
  to: '2026-10-31',
  pointOfSale: 4,
  number: 12,
  amount: 640000,
  date: '2026-11-02',
  status: 'emitida',
};
const past = reservation({ id: 'r0', date: '2026-10-05', paid: 40000, balance: 0, fulfilled: true });
const list = (n) =>
  Array.from({ length: n }, (_, i) => ({ ...october, id: `f${i}`, from: '2026-10-01', number: n - i }));

function open(answer, { path = '/mis-reservas', ...over } = {}) {
  const state = { answer };
  mockApi(
    tenantApi({
      'GET /bookings/mine': () => [200, { reservations: [reservation(), past] }],
      'GET /invoices/mine': () => state.answer(),
      ...over,
    }),
  );
  return { ...renderApp(path), user: userEvent.setup(), state };
}
const ok =
  (invoices, test = false) =>
  () => [200, { test, invoices }];
const title = () => screen.queryByRole('heading', { name: 'Mis facturas' });
const rows = () =>
  within(title().closest('section'))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('«Mis facturas», en Mis reservas', () => {
  it('una por renglón con su PDF, entre los próximos turnos y el historial', async () => {
    const half = { ...october, id: 'f3', from: '2026-09-07', to: '2026-09-07', number: 5, amount: 60000 };
    const { user } = open(ok([october, half]));
    await screen.findByRole('heading', { name: 'Mis facturas' });
    expect(rows()).toEqual([
      'Octubre de 2026 N.º 00004-00000012 · $640.000PDF',
      'Del 07/09/2026 N.º 00004-00000005 · $60.000PDF',
    ]);
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings.indexOf('Mis facturas')).toBe(headings.findIndex((text) => /^Historial/.test(text)) - 1);
    await user.click(
      screen.getByRole('button', { name: 'PDF de la factura de octubre de 2026, N.º 00004-00000012' }),
    );
    expect(downloadInvoicePdf).toHaveBeenCalledExactlyOnceWith(
      '/invoices/mine/f2/pdf',
      'Factura - Laura Gómez - octubre de 2026.pdf',
    );
    expect(screen.queryByRole('button', { name: /Ver más/ })).not.toBeInTheDocument();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('la anulada lo dice, y deja bajar también la nota de crédito', async () => {
    const { user } = open(ok([{ ...october, status: 'anulada', creditNoteNumber: 3 }]));
    expect(await screen.findByText('Anulada')).toBeInTheDocument();
    expect(rows()[0]).toContain('La anuló la nota de crédito N.º 00004-00000003');
    await user.click(
      screen.getByRole('button', {
        name: 'PDF de la nota de crédito que anuló la factura de octubre de 2026, N.º 00004-00000012',
      }),
    );
    expect(downloadInvoicePdf).toHaveBeenCalledExactlyOnceWith(
      '/invoices/mine/f2/credit-note/pdf',
      'Nota de crédito - Laura Gómez - octubre de 2026.pdf',
    );
  });

  it('las de prueba dicen que lo son', async () => {
    open(ok([october], true));
    await screen.findByRole('heading', { name: 'Mis facturas' });
    expect(rows()[0]).toContain('$640.000 · de prueba');
  });

  it('muestra las últimas 3; «Ver más» trae el resto y el foco sigue ahí', async () => {
    const { user } = open(ok(list(5)));
    const more = await screen.findByRole('button', { name: 'Ver más · quedan 2' });
    expect(rows()).toHaveLength(3);
    await user.click(more);
    expect(rows()).toHaveLength(5);
    expect(more).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^PDF de la factura/ })[3]).toHaveFocus();
  });

  it('mientras carga, o si no tiene ninguna, no aparece nada', async () => {
    let arrive;
    const t = open(() => new Promise((resolve) => (arrive = resolve)));
    await screen.findByRole('heading', { name: /^Historial/ });
    expect(title()).toBeNull();
    expect(screen.queryByRole('status', { name: /Cargando/ })).toBeNull();
    await act(async () => arrive([200, { test: false, invoices: [] }]));
    expect(title()).toBeNull();
    expect(screen.queryByText(/facturas/)).toBeNull();
    t.unmount();
  });

  it('si no se pudieron cargar no tapa lo demás, y se puede reintentar ahí mismo', async () => {
    const { user, state } = open(() => [500, { error: { message: 'Ocurrió un error inesperado.' } }]);
    expect(await screen.findByText(/No pudimos cargar tus facturas/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Historial/ })).toBeInTheDocument();
    let arrive;
    state.answer = () => new Promise((resolve) => (arrive = resolve));
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDisabled()); // sigue ahí
    await act(async () => arrive(ok([october])()));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.queryByText(/No pudimos cargar/)).not.toBeInTheDocument();
  });

  it('si fallaron los turnos, no suma otro error abajo', async () => {
    const down = () => [500, { error: { message: 'Ocurrió un error inesperado.' } }];
    open(down, { 'GET /bookings/mine': down });
    expect(await screen.findByText('Ocurrió un error inesperado.')).toBeInTheDocument();
    expect(title()).toBeNull();
  });

  it('si el PDF no se pudo bajar, lo dice; mientras baja no se toca otra vez', async () => {
    let fail;
    downloadInvoicePdf.mockReturnValue(new Promise((_done, reject) => (fail = reject)));
    const { user } = open(ok([october]));
    const button = await screen.findByRole('button', { name: /^PDF/ });
    await user.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    await act(async () => fail(new Error('No pudimos conectarnos.')));
    expect(
      await screen.findByText('No se pudo descargar el PDF: No pudimos conectarnos.'),
    ).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it('con la cuenta suspendida también están', async () => {
    open(ok([october]), {
      'GET /auth/session': () => [200, { user: { ...laura, status: 'suspendido' } }],
    });
    expect(await screen.findByRole('heading', { name: 'Mis facturas' })).toBeInTheDocument();
  });
});

describe('«Ver mis facturas», el botón del mail (?ver=facturas)', () => {
  const path = '/mis-reservas?ver=facturas';

  it('baja hasta ahí cuando ya están los turnos y las facturas, y limpia la dirección', async () => {
    let turns;
    const { router } = open(ok([october]), {
      path,
      'GET /bookings/mine': () => new Promise((resolve) => (turns = resolve)),
    });
    await waitFor(() => expect(turns).toBeDefined());
    await new Promise((done) => setTimeout(done, 30));
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled(); // los turnos van arriba: la correrían
    await act(async () => turns([200, { reservations: [reservation()] }]));
    await waitFor(() => expect(title()).toHaveFocus());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(Element.prototype.scrollIntoView.mock.instances[0]).toBe(title());
    expect(router.state.location.search).toBe('');
    expect(router.state.location.pathname).toBe('/mis-reservas');
  });

  it('si es la primera que recibe y ya tenía la página abierta, espera a la lista nueva', async () => {
    let arrive;
    const t = open(ok([]));
    await screen.findByRole('heading', { name: /^Historial/ });
    t.state.answer = () => new Promise((resolve) => (arrive = resolve));
    await act(async () => {
      t.qc.invalidateQueries(); // lo que hace la campanita al tocar el aviso
      await t.router.navigate(path);
    });
    await waitFor(() => expect(arrive).toBeDefined());
    expect(t.router.state.location.search).toBe('?ver=facturas');
    await act(async () => arrive(ok([october])()));
    await waitFor(() => expect(title()).toHaveFocus());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(t.router.state.location.search).toBe(''));
  });

  it('si no tiene ninguna queda en Mis reservas, sin más', async () => {
    const { router } = open(ok([]), { path });
    await screen.findByRole('heading', { name: /^Historial/ });
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(title()).toBeNull();
  });
});
