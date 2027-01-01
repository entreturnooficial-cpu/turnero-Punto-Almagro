import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';
import { downloadInvoicePdf } from './api/invoices.api.js';

vi.mock('./api/invoices.api.js', async (original) => ({
  ...(await original()),
  downloadInvoicePdf: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  downloadInvoicePdf.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const item = (date) => ({
  date,
  space: 'Consultorio',
  start: 960,
  end: 1200,
  hours: 4,
  machines: [],
  amount: 60000,
});
const row = (over = {}) => ({
  tenant: { id: 'u1', name: 'Laura Gómez', cuit: '27123456780', ivaCondition: 'monotributo' },
  amount: 60000,
  unpaid: 0,
  hours: 4,
  reservations: ['r1'],
  items: [item('2026-10-06')],
  missing: null,
  invoice: null,
  ...over,
});
const result = (over = {}) => ({
  emitidas: [],
  rechazadas: [],
  inciertas: [],
  revisar: [],
  faltan: [],
  sinIntentar: [],
  ...over,
});

async function open(rows, answer = result()) {
  mockApi(
    adminApi({
      'GET /invoices': () => [200, { mode: 'prueba', rows }],
      'POST /invoices/run': () => [200, answer],
      'POST /invoices/test': () => [200, answer],
    }),
  );
  renderApp('/admin/facturacion');
  const user = userEvent.setup();
  const bill = async () => {
    await user.click(await screen.findByRole('button', { name: 'Facturar' }));
    return screen.getByRole('dialog', { name: 'Confirmar la factura' });
  };
  return { user, bill };
}

describe('facturar: cuánto falta cobrar', () => {
  it('lo dice en la fila y en el cartel, antes de emitir', async () => {
    const { bill } = await open([
      row({
        amount: 180000,
        unpaid: 90000,
        items: [item('2026-10-06'), item('2026-10-13'), item('2026-10-20')],
      }),
    ]);
    expect(await screen.findByText('$90.000 sin cobrar')).toBeInTheDocument();
    const confirm = await bill();
    expect(confirm).toHaveTextContent('Le vas a facturar $180.000 a Laura Gómez');
    expect(confirm).toHaveTextContent('De esto, $90.000 todavía no se cobró.');
  });

  it('si está todo cobrado no dice nada; un turno es «1 turno», con su fecha', async () => {
    const { bill } = await open([row()]);
    expect(await screen.findByText('1 turno · 4 horas')).toBeInTheDocument();
    expect(screen.getByText('Mar 6/10 · Consultorio · 16 a 20 · $60.000')).toBeInTheDocument();
    await bill();
    expect(screen.queryByText(/sin cobrar|no se cobró/)).not.toBeInTheDocument();
  });

  it('una que quedó en duda es la de antes: lo que falta cobrar de las otras no va en su cartel', async () => {
    const invoice = {
      id: 'f1',
      status: 'incierta',
      period: '2026-10',
      amount: 60000,
      items: [item('2026-10-06')],
    };
    const { bill } = await open([row({ unpaid: 30000, invoice })]);
    expect(await bill()).not.toHaveTextContent('no se cobró');
  });

  it('sin turnos no habla de «cobrados»: también figuran los que se deben', async () => {
    await open([]);
    expect(await screen.findByText('No hay turnos en octubre de 2026.')).toBeInTheDocument();
  });
});

describe('facturar: si no salió', () => {
  const martin = { tenantId: 'u2' };
  it.each([
    [
      'ARCA la rechazó',
      { rechazadas: [{ tenantId: 'u1', motivo: '10015: La CUIT no figura activa.' }] },
      'ARCA rechazó la factura de Laura Gómez: 10015: La CUIT no figura activa. Revisá eso y volvé a tocar «Facturar».',
    ],
    [
      'quedó en duda',
      { inciertas: [{ tenantId: 'u1', number: 3 }] },
      'ARCA no contestó y no se sabe si la factura de Laura Gómez salió. En unos 3 minutos volvé a tocar «Facturar»: primero se lo pregunta, para no hacerla dos veces.',
    ],
    [
      'espera a otra que está en duda, aunque haya salido la de alguien más',
      {
        emitidas: [martin],
        inciertas: [{ tenantId: 'u3' }],
        sinIntentar: [{ tenantId: 'u1', motivo: 'Primero hay que confirmar la de Paula. Probá de nuevo' }],
      },
      'No se facturó a Laura Gómez. Primero hay que confirmar la de Paula. Probá de nuevo.',
    ],
    [
      'quedó para revisar',
      { revisar: [{ tenantId: 'u1' }] },
      'La factura de Laura Gómez quedó para revisar: resolvela arriba, en «Para revisar con ARCA».',
    ],
    [
      'le faltan datos',
      { faltan: [{ tenantId: 'u1', missing: 'CUIT' }] },
      'No se facturó a Laura Gómez: falta CUIT.',
    ],
    [
      'falló la conexión',
      { error: { codigo: 'sin_respuesta', mensaje: 'ARCA no respondió. Probá de nuevo en unos minutos' } },
      'ARCA no respondió. Probá de nuevo en unos minutos.',
    ],
  ])('%s: es un error, con el motivo y qué hacer', async (_why, answer, text) => {
    const { user, bill } = await open([row()], result(answer));
    await user.click(within(await bill()).getByRole('button', { name: 'Sí, facturar $60.000' }));
    const toast = (await screen.findByText(text)).closest('.toast');
    expect(toast).toHaveClass('error');
    expect(screen.queryByText(/Listo/)).not.toBeInTheDocument();
    expect(downloadInvoicePdf).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('si la suya salió, es «Listo» aunque después haya fallado otra cosa', async () => {
    const answer = result({
      emitidas: [{ tenantId: 'u1', id: 'f1' }],
      error: { codigo: 'falla', mensaje: 'Algo falló en el sistema. Probá de nuevo en unos minutos' },
    });
    const { user, bill } = await open([row()], answer);
    await user.click(within(await bill()).getByRole('button', { name: 'Sí, facturar $60.000' }));
    expect((await screen.findByText('Listo: 1 emitida.')).closest('.toast')).toHaveClass('ok');
    expect(downloadInvoicePdf).toHaveBeenCalledTimes(1);
  });

  it('si no había nada para facturar lo dice, sin tilde', async () => {
    const { user, bill } = await open([row()]);
    await user.click(within(await bill()).getByRole('button', { name: 'Sí, facturar $60.000' }));
    expect((await screen.findByText('No había nada nuevo para facturar.')).closest('.toast')).toHaveClass(
      'info',
    );
  });

  it('al probar la conexión, el motivo se lee entero', async () => {
    const answer = {
      mode: 'prueba',
      ok: false,
      error: { codigo: 'sin_respuesta', mensaje: 'ARCA no respondió. Probá de nuevo en unos minutos' },
    };
    const { user } = await open([row()], answer);
    await user.click(await screen.findByRole('button', { name: 'Probar la conexión con ARCA' }));
    expect(
      await screen.findByText(
        'La conexión con ARCA no anda: ARCA no respondió. Probá de nuevo en unos minutos.',
      ),
    ).toBeInTheDocument();
  });
});
