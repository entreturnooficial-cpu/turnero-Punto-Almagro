import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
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
            faltan: [{}],
            sinIntentar: [],
          },
        ],
      }),
    );
    renderApp('/admin/facturacion');
    const user = userEvent.setup();
    expect(await screen.findByRole('heading', { name: 'Facturación' })).toBeInTheDocument();
    expect(await screen.findByText('Laura Gómez')).toBeInTheDocument();
    expect(screen.getByLabelText('Mes')).toHaveValue('2026-10');
    expect(screen.getByText(/Para facturarle falta: CUIT y domicilio fiscal/)).toBeInTheDocument();
    expect(
      within(screen.getByText('Martín Ruiz').closest('tr')).getByRole('button', { name: 'Facturar' }),
    ).toBeDisabled();
    expect(screen.getByText('Modo prueba (no vale fiscalmente)')).toBeInTheDocument();
    const total = screen.getByText(/Total de octubre de 2026/).closest('tr');
    expect(within(total).getByText('$120.000')).toBeInTheDocument();

    expect(screen.queryByText('Facturar todo el mes')).not.toBeInTheDocument();
    await user.click(screen.getByText(/1 turnos/));
    expect(screen.getByText(/Consultorio 1.*Sculp/)).toBeInTheDocument();
    await user.click(
      within(screen.getByText('Laura Gómez').closest('tr')).getByRole('button', { name: 'Facturar' }),
    );
    expect(await screen.findByText('Listo: 1 emitida, 1 con datos incompletos.')).toBeInTheDocument();
    const call = fetch.mock.calls.find(([url, o]) => o.method === 'POST' && url.endsWith('/invoices/run'));
    expect(JSON.parse(call[1].body)).toEqual({ period: '2026-10', tenant: 'u1' });
    expect(downloadInvoicePdf).toHaveBeenCalledWith(
      '/invoices/f1/pdf',
      'Factura - Laura Gómez - octubre de 2026.pdf',
    );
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
    expect(within(dialog).queryByLabelText(/Categoría/)).not.toBeInTheDocument();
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
      adminApi({ 'GET /invoices': () => [200, { mode: 'prueba', rows, emitterMissing: 'Ingresos Brutos' }] }),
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
});
