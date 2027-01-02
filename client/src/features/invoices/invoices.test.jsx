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
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rows = [
  {
    tenant: { id: 'u1', name: 'Laura Gómez', cuit: '27123456780', ivaCondition: 'monotributo' },
    amount: 80000,
    hours: 8,
    reservations: ['r1', 'r2'],
    items: [
      {
        date: '2026-10-04',
        space: 'Consultorio 1',
        start: 480,
        end: 720,
        hours: 4,
        machines: ['Sculp'],
        amount: 40000,
      },
    ],
    missing: null,
    invoice: null,
  },
  {
    tenant: { id: 'u2', name: 'Martín Ruiz', cuit: '', ivaCondition: 'monotributo', address: '' },
    amount: 40000,
    hours: 4,
    reservations: ['r3'],
    missing: 'CUIT y domicilio fiscal',
    invoice: null,
  },
];

describe('facturación', () => {
  it('muestra turnos facturados y no consulta fechas invertidas', async () => {
    const billed = [
      {
        ...rows[0],
        amount: 0,
        hours: 0,
        reservations: [],
        items: [],
        allAmount: 40000,
        allHours: 4,
        allItems: [{ ...rows[0].items[0], invoiced: 'emitida' }],
        billed: [{ id: 'f2', from: '2026-10-01', to: '2026-10-07', pointOfSale: 4, number: 12 }],
      },
    ];
    const fetch = mockApi(adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows: billed }] }));
    renderApp('/admin/facturacion');
    expect(await screen.findByText(/Ya facturado en otra factura/)).toBeInTheDocument();
    expect(screen.getByText('N.º 00004-00000012')).toBeInTheDocument();
    expect(screen.getByText('Todo facturado')).toBeInTheDocument();
    expect(screen.queryByText('Sin emitir')).not.toBeInTheDocument();
    // Los turnos ya facturados se siguen viendo, marcados, con su monto (no $0).
    expect(screen.getByText(/1 turno ·/)).toBeInTheDocument();
    expect(screen.getByText(/Consultorio 1 .* ya facturado/)).toBeInTheDocument();
    expect(screen.getAllByText('$40.000').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Falta facturar/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Facturar' })).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'PDF' }));
    expect(downloadInvoicePdf).toHaveBeenCalledWith(
      '/invoices/f2/pdf',
      'Factura - Laura Gómez - del 01-10-2026 al 07-10-2026.pdf',
    );
    const calls = fetch.mock.calls.filter(([url]) => url.includes('/invoices?')).length;
    await user.clear(screen.getByLabelText('Desde'));
    await user.type(screen.getByLabelText('Desde'), '2026-11-01');
    expect(screen.getByText(/"Desde" tiene que ser anterior/)).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => url.includes('/invoices?')).length).toBe(calls);
    // Sin respuesta del servidor no se puede decir que ARCA esté apagado.
    expect(screen.queryByText('Apagada')).not.toBeInTheDocument();
    // Una fecha «hasta» que todavía no terminó (el reloj de las pruebas está en el 25/11/2026) se avisa ahí mismo.
    await user.clear(screen.getByLabelText('Desde'));
    await user.type(screen.getByLabelText('Desde'), '2026-11-01');
    await user.clear(screen.getByLabelText('Hasta'));
    await user.type(screen.getByLabelText('Hasta'), '2026-11-25');
    expect(screen.getByText(/La fecha "hasta" tiene que ser anterior a hoy/)).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => url.includes('/invoices?')).length).toBe(calls);
  });

  it('cuando una parte ya se facturó, dice cuánto falta facturar', async () => {
    const partial = [
      {
        ...rows[0],
        amount: 40000,
        hours: 4,
        reservations: ['r2'],
        allAmount: 80000,
        allHours: 8,
        allItems: [
          { ...rows[0].items[0], invoiced: 'emitida' },
          { ...rows[0].items[0], date: '2026-10-20', machines: [], invoiced: null },
        ],
        billed: [{ id: 'f2', from: '2026-10-01', to: '2026-10-07', pointOfSale: 4, number: 12 }],
      },
    ];
    mockApi(adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows: partial }] }));
    renderApp('/admin/facturacion');
    expect(await screen.findByText('Falta facturar $40.000')).toBeInTheDocument();
    expect(screen.getByText(/2 turnos/)).toBeInTheDocument();
    expect(screen.getAllByText(/ya facturado/)).toHaveLength(1);
    expect(screen.queryByText('Todo facturado')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Facturar' })).toBeInTheDocument();
  });

  it('muestra el mes anterior, quién tiene datos incompletos y factura todo', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /invoices': (_b, q) => [200, { mode: 'prueba', period: q.get('period'), rows }],
        'POST /invoices/run': (b) => [
          200,
          {
            ambiente: 'prueba',
            period: b.period,
            emitidas: [{ tenantId: 'u1', id: 'f1' }],
            rechazadas: [],
            inciertas: [],
            revisar: [],
            faltan: [],
            sinIntentar: [],
          },
        ],
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'Facturación' })).toBeInTheDocument();
    expect(await screen.findByText('Laura Gómez')).toBeInTheDocument();
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-10-01');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-10-31');
    expect(
      fetch.mock.calls.some(([url]) => url.includes('from=2026-10-01') && url.includes('to=2026-10-31')),
    ).toBe(true);
    expect(screen.getByText(/Para facturarle falta: CUIT y domicilio fiscal/)).toBeInTheDocument();
    expect(
      within(screen.getByText('Martín Ruiz').closest('tr')).getByRole('button', { name: 'Facturar' }),
    ).toBeDisabled();
    expect(screen.getByText('Modo prueba (no vale fiscalmente)')).toBeInTheDocument();
    const total = screen.getByText(/Total de octubre de 2026/).closest('tr');
    expect(within(total).getByText('$120.000')).toBeInTheDocument();

    expect(screen.queryByText('Facturar todo el mes')).not.toBeInTheDocument();
    await user.click(screen.getByText(/1 turno ·/));
    expect(screen.getByText(/Consultorio 1.*Sculp/)).toBeInTheDocument();
    await user.click(
      within(screen.getByText('Laura Gómez').closest('tr')).getByRole('button', { name: 'Facturar' }),
    );
    // Primero el cartel de seguridad: hasta confirmar no se manda nada.
    const posted = () =>
      fetch.mock.calls.some(([url, o]) => o.method === 'POST' && url.endsWith('/invoices/run'));
    const confirm = screen.getByRole('dialog', { name: 'Confirmar la factura' });
    expect(confirm).toHaveTextContent('Modo prueba: no vale fiscalmente.');
    expect(posted()).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Sí, facturar $80.000' }));
    expect(await screen.findByText('Listo: 1 emitida.')).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url, o]) => o.method === 'POST' && url.endsWith('/invoices/run'));
    // Va también lo que mostró el cartel: si cambió en el medio, el servidor no factura.
    expect(JSON.parse(call[1].body)).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
      tenant: 'u1',
      expected: { amount: 80000, reservations: ['r1', 'r2'] },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(downloadInvoicePdf).toHaveBeenCalledWith(
      '/invoices/f1/pdf',
      'Factura - Laura Gómez - octubre de 2026.pdf',
    );
  });

  it('antes de facturar muestra el monto y las horas de cada espacio y de cada máquina', async () => {
    const laura = {
      ...rows[0],
      amount: 80000,
      hours: 7.5,
      reservations: ['r1', 'r2', 'r3'],
      items: [
        {
          date: '2026-10-04',
          space: 'Consultorio 1',
          start: 480,
          end: 720,
          hours: 4,
          machines: ['Sculp'],
          amount: 40000,
        },
        {
          date: '2026-10-11',
          space: 'Gabinete',
          start: 600,
          end: 690,
          hours: 1.5,
          machines: ['Depilación definitiva', 'Sculp'],
          amount: 25000,
        },
        {
          date: '2026-10-18',
          space: 'Consultorio 1',
          start: 480,
          end: 600,
          hours: 2,
          machines: [],
          amount: 15000,
        },
      ],
    };
    const changed = 'No se facturó: cambiaron los turnos de esta profesional desde que abriste el cartel.';
    const fetch = mockApi(
      adminApi({
        'GET /invoices': () => [200, { mode: 'real', rows: [laura] }],
        'POST /invoices/run': () => [
          200,
          {
            ambiente: 'real',
            emitidas: [],
            rechazadas: [],
            inciertas: [],
            revisar: [],
            faltan: [],
            sinIntentar: [],
            error: { codigo: 'cambio_desde_el_cartel', mensaje: changed },
          },
        ],
      }),
    );
    const downloads = downloadInvoicePdf.mock.calls.length;
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Facturar' }));
    const confirm = screen.getByRole('dialog', { name: 'Confirmar la factura' });
    expect(confirm).toHaveTextContent('Le vas a facturar $80.000 a Laura Gómez por:');
    // Sale de los nombres de cada turno: un espacio o una máquina nuevos aparecen solos.
    expect(
      within(confirm)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      '6 horas de Consultorio 1',
      '1 h 30 min de Gabinete',
      '1 h 30 min de equipo Depilación definitiva',
      '5 h 30 min de equipo Sculp',
    ]);
    expect(confirm).toHaveTextContent('3 turnos de octubre de 2026.');
    expect(confirm).toHaveTextContent(/factura real: una vez emitida no se puede borrar/);
    // «Volver» no factura nada.
    await user.click(within(confirm).getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetch.mock.calls.some(([, o]) => o.method === 'POST')).toBe(false);
    // Si algo cambió desde que se abrió el cartel, el servidor no factura y se avisa.
    await user.click(screen.getByRole('button', { name: 'Facturar' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Sí, facturar $80.000' }),
    );
    expect(await screen.findByText(changed)).toBeInTheDocument();
    expect(downloadInvoicePdf.mock.calls.length).toBe(downloads);
  });

  it('el cartel de una factura en duda muestra la que quedó guardada', async () => {
    const pending = [
      {
        ...rows[0],
        invoice: {
          id: 'f9',
          status: 'incierta',
          period: '2026-10-01..2026-10-07',
          amount: 30000,
          reservations: ['r0'],
          items: [{ ...rows[0].items[0], hours: 3, end: 660, machines: [] }],
        },
      },
    ];
    const fetch = mockApi(
      adminApi({
        'GET /invoices': () => [200, { mode: 'prueba', rows: pending }],
        'POST /invoices/run': () => [
          200,
          { emitidas: [], rechazadas: [], inciertas: [], revisar: [], faltan: [], sinIntentar: [] },
        ],
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Facturar' }));
    const confirm = screen.getByRole('dialog', { name: 'Confirmar la factura' });
    expect(confirm).toHaveTextContent('Le vas a facturar $30.000 a Laura Gómez por:');
    expect(
      within(confirm)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['3 horas de Consultorio 1']);
    expect(confirm).toHaveTextContent('1 turno del 01/10/2026 al 07/10/2026.');
    expect(confirm).toHaveTextContent(/primero se le pregunta a ARCA si ya salió/);
    await user.click(within(confirm).getByRole('button', { name: 'Sí, facturar $30.000' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Va lo del cartel, que es lo de esa factura y no lo que le falta: si la resolvieron desde otro lado, no se factura otra cosa.
    const call = fetch.mock.calls.find(([url, o]) => o.method === 'POST' && url.endsWith('/invoices/run'));
    expect(JSON.parse(call[1].body)).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
      tenant: 'u1',
      expected: { amount: 30000, reservations: ['r0'] },
    });
  });

  it('permite completar los datos de facturación', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /invoices': () => [200, { mode: 'prueba', rows }],
        'PATCH /users/u2/profile': (body) => [200, { user: body }],
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Completar datos' }));
    const dialog = screen.getByRole('dialog', { name: 'Datos para facturar a Martín Ruiz' });
    await user.type(within(dialog).getByLabelText('CUIT'), '20-12345678-6');
    await user.type(within(dialog).getByLabelText('Domicilio fiscal'), 'Calle 123');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await screen.findByText('Se guardaron los datos de Martín Ruiz.');
    const call = fetch.mock.calls.find(
      ([url, o]) => o.method === 'PATCH' && url.endsWith('/users/u2/profile'),
    );
    expect(JSON.parse(call[1].body)).toEqual({
      cuit: '20-12345678-6',
      ivaCondition: 'monotributo',
      address: 'Calle 123',
    });
  });

  it('a una consumidora final no le pide el domicilio', async () => {
    const fetch = mockApi(
      adminApi({
        'GET /invoices': () => [200, { mode: 'prueba', rows }],
        'PATCH /users/u2/profile': (body) => [200, { user: body }],
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Completar datos' }));
    const dialog = screen.getByRole('dialog', { name: 'Datos para facturar a Martín Ruiz' });
    await user.type(within(dialog).getByLabelText('CUIT'), '20-12345678-6');
    await user.selectOptions(within(dialog).getByLabelText('Condición frente al IVA'), 'consumidor_final');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await screen.findByText('Se guardaron los datos de Martín Ruiz.');
    const call = fetch.mock.calls.find(
      ([url, o]) => o.method === 'PATCH' && url.endsWith('/users/u2/profile'),
    );
    expect(JSON.parse(call[1].body)).toEqual({ cuit: '20-12345678-6', ivaCondition: 'consumidor_final' });
  });

  it('bloquea todas las filas cuando faltan datos del consultorio', async () => {
    mockApi(
      adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows, emitterMissing: 'razón social' }] }),
    );
    renderApp('/admin/facturacion');
    expect(await screen.findByText(/faltan datos del consultorio/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Facturar' }).every((button) => button.disabled)).toBe(true);
  });

  it('descarga el PDF de una factura emitida', async () => {
    const issued = [
      { ...rows[0], invoice: { id: 'f1', status: 'emitida', period: '2026-09', pointOfSale: 1, number: 2 } },
    ];
    mockApi(
      adminApi({
        'GET /invoices': (_b, q) => [200, { mode: 'prueba', period: q.get('period'), rows: issued }],
      }),
    );
    renderApp('/admin/facturacion');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'PDF' }));
    expect(downloadInvoicePdf).toHaveBeenCalledWith(
      '/invoices/f1/pdf',
      'Factura - Laura G\u00f3mez - septiembre de 2026.pdf',
    );
  });

  it('con ARCA apagado no deja facturar y explica qué falta', async () => {
    mockApi(
      adminApi({ 'GET /invoices': (_b, q) => [200, { mode: 'apagado', period: q.get('period'), rows }] }),
    );
    renderApp('/admin/facturacion');
    expect(await screen.findByText('Laura Gómez')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Facturar' }).every((button) => button.disabled)).toBe(true);
    expect(screen.getByText(/hace falta el certificado de ARCA/)).toBeInTheDocument();
  });

  it('avisa de la factura con un turno cancelado y hace la nota de crédito', async () => {
    const due = {
      id: 'f9',
      tenant: { id: 'u1', name: 'Laura Gómez' },
      from: '2026-10-01',
      to: '2026-10-31',
      pointOfSale: 3,
      number: 7,
      amount: 80000,
      count: 2,
      cancelled: 1,
      cancelledAmount: 40000,
      status: null,
      notes: null,
    };
    let done = false;
    const fetch = mockApi(
      adminApi({
        'GET /invoices': () => [
          200,
          {
            mode: 'prueba',
            rows: [],
            creditNotesDue: done ? [] : [due],
            voided: done ? [{ ...due, creditNoteNumber: 4 }] : [],
          },
        ],
        'POST /invoices/f9/credit-note': () => {
          done = true;
          return [200, { status: 'emitida', id: 'f9', number: 4 }];
        },
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'Facturas para anular' })).toBeInTheDocument();
    expect(screen.getByText(/Se canceló 1 de 2 turnos/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hacer nota de crédito' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/El turno que no se canceló queda sin facturar/)).toBeInTheDocument();
    const posts = () => fetch.mock.calls.filter(([url]) => url.includes('/credit-note')).length;
    expect(posts()).toBe(0); // nada sale sin confirmar
    await user.click(within(dialog).getByRole('button', { name: 'Sí, hacer la nota de crédito' }));
    expect(await screen.findByRole('heading', { name: 'Facturas anuladas' })).toBeInTheDocument();
    expect(posts()).toBe(1);
    expect(screen.queryByRole('heading', { name: 'Facturas para anular' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'PDF de la nota' }));
    expect(downloadInvoicePdf).toHaveBeenCalledWith(
      '/invoices/f9/credit-note/pdf',
      'Nota de crédito - Laura Gómez - octubre de 2026.pdf',
    );
  });

  it('anula desde la tabla una factura mal hecha, sin turnos cancelados', async () => {
    const row = {
      tenant: { id: 'u1', name: 'Laura Gómez', cuit: '20123456786' },
      amount: 0,
      hours: 0,
      reservations: [],
      items: [],
      allAmount: 80000,
      allHours: 8,
      allItems: [],
      missing: null,
      invoice: {
        id: 'f5',
        status: 'emitida',
        period: '2026-10',
        pointOfSale: 3,
        number: 12,
        amount: 80000,
        cae: '12345678901234',
        reservations: ['r1', 'r2'],
      },
      billed: [],
    };
    const fetch = mockApi(
      adminApi({
        'GET /invoices': () => [200, { mode: 'prueba', rows: [row], creditNotesDue: [], voided: [] }],
        'POST /invoices/f5/credit-note': () => [200, { status: 'emitida', id: 'f5', number: 1 }],
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Anular' }));
    const dialog = await screen.findByRole('dialog', { name: 'Anular la factura' });
    expect(within(dialog).getByText(/00003-00000012/)).toHaveTextContent('$80.000');
    expect(within(dialog).getByText(/Sus 2 turnos quedan sin facturar/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Sí, hacer la nota de crédito' }));
    expect(
      await screen.findByText('Listo: la factura quedó anulada con la nota de crédito.'),
    ).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => url.includes('/f5/credit-note'))).toHaveLength(1);
  });

  it('muestra por qué ARCA rechazó una factura', async () => {
    const rejected = {
      ...rows[0],
      invoice: {
        id: 'f1',
        status: 'rechazada',
        period: '2026-10',
        pointOfSale: 3,
        number: 9,
        notes: [
          { codigo: 10015, mensaje: 'Dato mal' },
          { codigo: 0, mensaje: 'Aviso nuestro' },
        ],
      },
    };
    mockApi(adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows: [rejected] }] }));
    renderApp('/admin/facturacion');
    expect(await screen.findByText('10015: Dato mal | Aviso nuestro')).toBeInTheDocument();
    expect(screen.getByText('Rechazada por ARCA')).toBeInTheDocument();
    // Ese número no se usó: le toca a la próxima factura.
    expect(screen.queryByText(/00000009/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Facturar' })).toBeInTheDocument();
  });

  it('una factura liberada figura sin emitir, sin el número que no era suyo', async () => {
    const freed = {
      ...rows[0],
      invoice: {
        id: 'f1',
        status: 'rechazada',
        period: '2026-10',
        pointOfSale: 3,
        number: 8,
        notes: [{ codigo: 0, mensaje: 'Se liberó' }],
      },
    };
    mockApi(adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows: [freed] }] }));
    renderApp('/admin/facturacion');
    expect(await screen.findByText('Se liberó')).toBeInTheDocument();
    expect(screen.getAllByText('Sin emitir')).toHaveLength(1);
    expect(screen.queryByText(/00000008/)).not.toBeInTheDocument();
  });

  it.each([
    [
      'liberar',
      'Sí, liberarla',
      { docNro: '20123456786', total: 999, fecha: '2026-11-02', cae: '1' },
      /no salió/,
    ],
    ['liberar', 'Sí, liberarla', null, /no salió/],
    [
      'vincular',
      'Sí, vincularla',
      { docNro: '27123456780', total: 40000, fecha: '2026-11-02', cae: '1' },
      /sí salió/,
    ],
  ])(
    'revisa con ARCA una factura en duda y ofrece solo lo que corresponde: %s',
    async (action, ok, arca, why) => {
      let resolved = null;
      let asked = 0;
      const item = {
        id: 'f3',
        kind: 'factura',
        tenant: { id: 'u1', name: 'Laura Gómez' },
        from: '2026-10-01',
        to: '2026-10-31',
        pointOfSale: 3,
        number: 8,
        amount: 40000,
      };
      mockApi(
        adminApi({
          'GET /invoices': () => [200, { mode: 'prueba', rows: [], reviews: resolved ? [] : [item] }],
          'GET /invoices/f3/review': () => (
            asked++,
            [
              200,
              {
                status: 'ok',
                kind: 'factura',
                number: 8,
                pointOfSale: 3,
                ours: { docNro: '27123456780', total: 40000, fecha: '2026-11-01' },
                arca,
                action,
              },
            ]
          ),
          'POST /invoices/f3/review': (b) => {
            resolved = b.action;
            return [200, { status: 'ok', action: b.action }];
          },
        }),
      );
      renderApp('/admin/facturacion');
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: 'Revisar con ARCA' }));
      const dialog = await screen.findByRole('dialog');
      const button = await within(dialog).findByRole('button', { name: ok });
      expect(within(dialog).getByText(why)).toBeInTheDocument();
      if (!arca) expect(within(dialog).getByText(/ningún comprobante con ese número/)).toBeInTheDocument();
      expect(resolved).toBeNull();
      await user.click(button);
      await waitFor(() => expect(resolved).toBe(action));
      await waitFor(() =>
        expect(screen.queryByRole('heading', { name: 'Para revisar con ARCA' })).not.toBeInTheDocument(),
      );
      expect(asked).toBe(1); // no se le vuelve a preguntar a ARCA por lo ya resuelto
    },
  );

  it('muestra aparte la plata que quedó por cancelaciones', async () => {
    const kept = [
      {
        id: 'r1',
        tenant: { id: 'u1', name: 'Laura Gómez' },
        date: '2026-10-20',
        space: 'Box 1',
        cancelledOn: '2026-10-19',
        amount: 20000,
      },
    ];
    mockApi(adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows: [], kept }] }));
    renderApp('/admin/facturacion');
    expect(
      await screen.findByRole('heading', { name: 'Plata que quedó por cancelaciones' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/No está en ninguna factura/)).toHaveTextContent('$20.000');
    expect(screen.getByText('1 reserva')).toBeInTheDocument();
  });
});
