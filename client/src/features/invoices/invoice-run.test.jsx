import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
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

it('con poca señal, el cartel se cierra apenas sale la factura: no espera a que se traiga todo de nuevo', async () => {
  const issued = { tenant: 'u1', name: 'Laura Gómez', amount: 60000, number: '0002-00000001' };
  const { user, bill } = await open([row()], result({ emitidas: [issued] }));
  const confirm = await bill();
  const answer = globalThis.fetch;
  vi.stubGlobal('fetch', (url, o) => (o.method === 'POST' ? answer(url, o) : new Promise(() => {})));
  await user.click(within(confirm).getByRole('button', { name: /^Sí, facturar/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Facturar' })).toBeDisabled(); // hasta la lista nueva: la de la vista es la vieja
});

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

  it('baja la que se pidió, aunque de paso se haya confirmado otra suya de otras fechas', async () => {
    const hers = { tenantId: 'u1', name: 'Laura Gómez', pointOfSale: 4 };
    const answer = result({
      period: '2026-10',
      emitidas: [
        { ...hers, id: 'f1', period: '2026-09', number: 11 },
        { ...hers, id: 'f2', period: '2026-10', number: 12 },
      ],
    });
    const { user, bill } = await open([row()], answer);
    await user.click(within(await bill()).getByRole('button', { name: 'Sí, facturar $60.000' }));
    const text =
      'Listo: 1 emitida. La factura de Laura Gómez de septiembre de 2026, que había quedado en duda, salió: es la N.º 00004-00000011.';
    expect((await screen.findByText(text)).closest('.toast')).toHaveClass('ok');
    expect(downloadInvoicePdf).toHaveBeenCalledExactlyOnceWith(
      '/invoices/f2/pdf',
      'Factura - Laura Gómez - octubre de 2026.pdf',
    );
  });

  it('si en el camino ARCA rechazó otra que estaba en duda, dice de quién es y qué hacer', async () => {
    const answer = result({
      period: '2026-10',
      emitidas: [{ tenantId: 'u1', id: 'f2', period: '2026-10' }],
      rechazadas: [{ tenantId: 'u9', name: 'Valeria Paz', period: '2026-09', motivo: '10036: Fecha vieja' }],
    });
    const { user, bill } = await open([row()], answer);
    await user.click(within(await bill()).getByRole('button', { name: 'Sí, facturar $60.000' }));
    const text =
      'Listo: 1 emitida. La factura de Valeria Paz de septiembre de 2026, que había quedado en duda, no salió: ARCA la rechazó (10036: Fecha vieja). Elegí esas fechas y hacela de nuevo.';
    expect((await screen.findByText(text)).closest('.toast')).toHaveClass('error');
    expect(downloadInvoicePdf).toHaveBeenCalledTimes(1); // la suya salió
  });

  it('si el mail no salió, avisa que le mande el PDF', async () => {
    const answer = result({ emitidas: [{ tenantId: 'u1', id: 'f1', mailed: false }] });
    const { user, bill } = await open([row()], answer);
    await user.click(within(await bill()).getByRole('button', { name: 'Sí, facturar $60.000' }));
    const text = 'Listo: 1 emitida. El mail no salió: mandale vos el PDF.';
    expect((await screen.findByText(text)).closest('.toast')).toHaveClass('error');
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

describe('un turno que apareció después de facturar ese mes', () => {
  const issued = { id: 'f1', status: 'emitida', period: '2026-10', pointOfSale: 4, number: 12 };
  const other = row({ tenant: { id: 'u2', name: 'Martín Ruiz', cuit: '20123456786' } });

  it('elige sus fechas con un botón, y deja lista la fila para facturarle', async () => {
    const late = row({
      reservations: ['r8', 'r9'],
      items: [item('2026-10-13'), item('2026-10-20')],
      invoice: issued,
    });
    const asked = [];
    mockApi(
      adminApi({
        'GET /invoices': (_b, q) => {
          asked.push([q.get('from'), q.get('to')]);
          const rows = q.get('from') === '2026-10-13' ? [other, { ...late, invoice: null }] : [other, late];
          return [200, { mode: 'prueba', rows }];
        },
      }),
    );
    renderApp('/admin/facturacion');
    const text = await screen.findByText(/Hay 2 turnos de estas fechas que no estaban cuando facturaste/);
    expect(text).toHaveTextContent('van en otra factura.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Elegir esas fechas' }));
    await waitFor(() => expect(asked.at(-1)).toEqual(['2026-10-13', '2026-10-20']));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-13');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-10-20');
    expect(
      screen.getByText('Elegimos las fechas de esos turnos: ahora facturale a Laura Gómez.'),
    ).toBeInTheDocument();
    const hers = (await screen.findByText('Laura Gómez')).closest('tr');
    await waitFor(() => expect(within(hers).getByRole('button', { name: 'Facturar' })).toHaveFocus());
    expect(screen.queryByText(/que no estaba/)).not.toBeInTheDocument();
  });

  it('con uno solo, habla de uno', async () => {
    await open([row({ items: [item('2026-10-13')], invoice: issued })]);
    expect(await screen.findByText(/^Hay 1 turno de estas fechas/)).toHaveTextContent(
      'Hay 1 turno de estas fechas que no estaba cuando facturaste: va en otra factura.',
    );
  });

  it('con las fechas de una sola no ofrece facturar a todas; si las cambia a mano, sí', async () => {
    const sofia = row({ tenant: { id: 'u4', name: 'Sofía Medina', cuit: '20123456786' } });
    const { user } = await open([other, sofia, row({ items: [item('2026-10-13')], invoice: issued })]);
    const all = () => screen.queryByRole('button', { name: /^Facturar a \d+ profesionales/ });
    await screen.findByText('Laura Gómez');
    expect(all()).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Elegir esas fechas' }));
    await waitFor(() => expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-13'));
    await screen.findByText('Sofía Medina');
    expect(all()).toBeNull(); // a Martín y a Sofía les haría una factura de ese día suelto
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(all()).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Volver a las fechas de antes' })).not.toBeInTheDocument();
  });

  it('y con un botón vuelve a las fechas que tenía', async () => {
    const { user } = await open([other, row({ items: [item('2026-10-13')], invoice: issued })]);
    await user.click(await screen.findByRole('button', { name: 'Elegir esas fechas' }));
    await waitFor(() => expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-13'));
    await user.click(screen.getByRole('button', { name: 'Volver a las fechas de antes' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-10-31');
    expect(screen.queryByRole('button', { name: 'Volver a las fechas de antes' })).not.toBeInTheDocument();
  });
});

describe('una factura que quedó en duda, de otras fechas', () => {
  const day = { from: '2026-10-13', to: '2026-10-13' };
  const doubt = { id: 'f7', ...day, pointOfSale: 4, number: 14, amount: 60000 };
  const hers = { id: 'u1', name: 'Laura Gómez' };
  const october = { id: 'f1', status: 'emitida', period: '2026-10', pointOfSale: 4, number: 12 };
  const inRow = row({
    amount: 0,
    reservations: [],
    items: [],
    invoice: october,
    billed: [{ ...doubt, status: 'incierta', period: '2026-10-13..2026-10-13', count: 1 }],
  });
  const pending = row({ invoice: { ...doubt, status: 'incierta', reservations: ['r9'], items: [] } });

  /** El mes, con la factura del 13 en duda; en esas fechas, esa es la de su fila. */
  async function month(rows) {
    mockApi(
      adminApi({
        'GET /invoices': (_b, q) => [
          200,
          q.get('from') === day.from
            ? { mode: 'prueba', rows: [pending], doubts: [] }
            : { mode: 'prueba', rows, doubts: [{ ...doubt, tenant: hers }] },
        ],
      }),
    );
    renderApp('/admin/facturacion');
    return userEvent.setup();
  }

  it('se ve arriba, aunque ese mes no tenga turnos; el botón pone esas fechas y deja lista la fila', async () => {
    const user = await month([]);
    const box = within(await screen.findByRole('region', { name: 'Facturas en duda' }));
    expect(
      box.getByText(/^ARCA no contestó cuando se hicieron y no se sabe si salieron\./),
    ).toBeInTheDocument();
    expect(box.getByRole('listitem')).toHaveTextContent(
      'Laura Gómez · factura N.º 00004-00000014 del 13/10/2026, por $60.000',
    );
    await user.click(box.getByRole('button', { name: 'Ver esas fechas' }));
    await waitFor(() => expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-13'));
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-10-13');
    const line = (await screen.findByText('Se está confirmando con ARCA')).closest('tr');
    await waitFor(() => expect(within(line).getByRole('button', { name: 'Facturar' })).toHaveFocus());
    expect(screen.queryByRole('region', { name: 'Facturas en duda' })).not.toBeInTheDocument();
  });

  it('su fila no dice «Todo facturado»: dice en cuál está y que quedó en duda', async () => {
    const user = await month([inRow]);
    const line = (await screen.findByText('Emitida')).closest('tr');
    expect(line).toHaveTextContent(
      '1 turno está en la factura N.º 00004-00000014 del 13/10/2026, que quedó en duda con ARCA.',
    );
    expect(line).not.toHaveTextContent('Todo facturado');
    // La de octubre se baja y se anula; la que está en duda, no.
    expect(within(line).getAllByRole('button', { name: 'PDF' })).toHaveLength(1);
    expect(within(line).getAllByRole('button', { name: 'Anular' })).toHaveLength(1);
    await user.click(within(line).getByRole('button', { name: 'Ver esas fechas' }));
    await waitFor(() => expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-13'));
  });

  it.each([
    ['en duda', 'incierta'],
    ['para revisar', 'revisar'],
  ])(
    'si es la única de esas fechas y quedó %s, no ofrece bajar las facturas: todavía no hay ninguna',
    async (how, status) => {
      await month([{ ...inRow, invoice: null, billed: [{ ...inRow.billed[0], status }] }]);
      const line = (await screen.findByText(new RegExp(`que quedó ${how} con ARCA`))).closest('tr');
      expect(line).not.toHaveTextContent('Todo facturado');
      const button = status === 'revisar' ? 'Revisar con ARCA' : 'Ver esas fechas';
      expect(within(line).getByRole('button', { name: button })).toBeEnabled();
      expect(screen.queryByRole('button', { name: /Descargar todas/ })).not.toBeInTheDocument();
    },
  );

  it('si los demás turnos están en otra factura, no parece que esté todo facturado', async () => {
    await month([{ ...inRow, invoice: null, billed: [...inRow.billed, october] }]);
    const line = (await screen.findByText(/que quedó en duda con ARCA/)).closest('tr');
    expect(line).toHaveTextContent('También en otra factura: N.º 00004-00000012');
    expect(line).not.toHaveTextContent(/[Yy]a facturado|Todo facturado/);
    expect(screen.getByRole('button', { name: /Descargar todas/ })).toBeInTheDocument();
  });
});
