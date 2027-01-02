import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi, detail } from '../../test/admin-fixtures.js';

/* «Lo que entró y lo que se devolvió», mes por mes. "Hoy" es el miércoles 25/11/2026 a las 10:00. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const turn = (id, date, over = {}) => ({
  id,
  date,
  start: 480,
  end: 720,
  box: { name: 'Gabinete' },
  ...over,
});
let n = 0;
const entry = (over = {}) => ({
  id: `e${++n}`,
  type: 'in',
  what: 'total',
  method: 'mp',
  amount: 60000,
  at: '2026-11-20T15:00:00.000Z',
  tenant: { id: 'u1', name: 'Laura Gómez' },
  turns: [turn('r5', '2026-12-03')],
  ...over,
});
const monthData = (entries) => {
  const sum = (type) => entries.filter((e) => e.type === type).reduce((total, e) => total + e.amount, 0);
  return { in: sum('in'), out: sum('out'), entries };
};

/** Abre Pagos. months: los renglones de cada mes («2026-11»). Devuelve los meses que se pidieron. */
async function open(months, over = {}) {
  const asked = [];
  mockApi(
    adminApi({
      'GET /payments/history': (_b, q) => {
        const month = q.get('month');
        asked.push(month);
        return [200, { month, ...monthData(months[month] ?? []) }];
      },
      'GET /bookings/r7': () => [200, { reservation: detail({ id: 'r7' }) }],
      ...over,
    }),
  );
  renderApp('/admin/pagos');
  const ledger = within(await screen.findByRole('region', { name: 'Lo que entró y lo que se devolvió' }));
  return { ledger, asked, user: userEvent.setup() };
}
/** El número de arriba que dice eso. */
const total = (ledger, label) => ledger.getByText(label, { selector: 'dt' }).nextSibling.textContent;
const rows = (ledger) => ledger.getAllByRole('listitem').map((li) => li.textContent);

describe('lo que entró y lo que se devolvió', () => {
  it('suma el mes y dice de quién, qué fue, por dónde, cuánto y qué día', async () => {
    const four = ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'].map((date, i) =>
      turn(`t${i}`, date),
    );
    const { ledger } = await open({
      '2026-11': [
        entry({ type: 'out', what: 'cancelacion', amount: 30000, at: '2026-11-25T02:30:00.000Z' }), // todavía es 24
        entry({ type: 'out', what: 'cancelacion', amount: 1000, method: 'efectivo', turns: [] }),
        entry({ type: 'out', what: 'cambio_box', amount: 2000, method: 'efectivo' }),
        entry({ type: 'out', what: 'maquina', amount: 3000 }),
        entry({ type: 'out', what: 'sobrante', amount: 4000, turns: [] }),
        entry({ what: 'sobrante', amount: 4000, turns: [] }),
        entry({ what: 'sena', amount: 120000, turns: four }),
      ],
      '2026-10': [
        entry({ what: 'total', amount: 240000, turns: four }),
        entry({ what: 'saldo', amount: 90000, method: 'efectivo', turns: four.slice(0, 3) }),
        entry({ what: 'sena' }),
        entry({ what: 'saldo', method: 'efectivo' }),
        entry({ what: 'maquina' }),
        entry(),
        entry({ tenant: null }),
      ],
    });
    expect(await ledger.findByText('Noviembre de 2026')).toBeInTheDocument();
    expect(ledger.getByText(/^Va por el día en que se pagó/)).toHaveTextContent(
      'Va por el día en que se pagó (en efectivo, el día en que lo anotaste), no por el del turno. Lo de Mercado Pago, sin descontar su comisión.',
    );
    expect([total(ledger, 'Entró'), total(ledger, 'Se devolvió')]).toEqual(['$124.000', '$40.000']);
    expect(rows(ledger)).toEqual([
      'Laura Gómez Se devolvió − $30.000 Devolución por el turno cancelado del jue 3/12 · Mercado Pago Mar 24/11',
      'Laura Gómez Se devolvió − $1.000 Devolución por un turno cancelado · Efectivo Vie 20/11',
      'Laura Gómez Se devolvió − $2.000 Diferencia por el cambio de consultorio · Efectivo Vie 20/11',
      'Laura Gómez Se devolvió − $3.000 Equipo que se quitó · Mercado Pago Vie 20/11',
      'Laura Gómez Se devolvió − $4.000 Pago que no correspondía · Mercado Pago Vie 20/11',
      'Laura Gómez Entró + $4.000 Pago que no correspondía · Mercado Pago Vie 20/11',
      'Laura Gómez Entró + $120.000 Seña de 4 turnos desde el mar 1/12 · Mercado Pago Vie 20/11',
    ]);
    await userEvent.setup().click(ledger.getByRole('button', { name: 'Mes anterior' }));
    await ledger.findByText(/Seña del jue 3\/12/);
    expect(rows(ledger).map((r) => r.match(/\$[\d.]+ (.*) · /)[1])).toEqual([
      '4 turnos desde el mar 1/12',
      'Saldo de 3 turnos desde el mar 1/12',
      'Seña del jue 3/12',
      'Saldo del jue 3/12',
      'Equipo del jue 3/12',
      'Turno del jue 3/12',
      'Turno del jue 3/12',
    ]);
    expect(rows(ledger).at(-1)).toMatch(/^Alguien que ya no está Entró/);
  });

  it('arranca en este mes, no pasa de él, y uno sin nada lo dice', async () => {
    const { ledger, asked, user } = await open({});
    expect(await ledger.findByText('En noviembre todavía no entró ni se devolvió nada.')).toBeInTheDocument();
    expect(ledger.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled();
    for (let i = 0; i < 11; i++) await user.click(ledger.getByRole('button', { name: 'Mes anterior' }));
    expect(await ledger.findByText('Diciembre de 2025')).toBeInTheDocument();
    expect(await ledger.findByText('En diciembre no entró ni se devolvió nada.')).toBeInTheDocument();
    await user.click(ledger.getByRole('button', { name: 'Mes siguiente' }));
    expect(await ledger.findByText('Enero de 2026')).toBeInTheDocument();
    expect(asked[0]).toBe('2026-11');
    expect(asked).toContain('2025-12');
  });

  it('un renglón abre su turno; si son varios, muestra cuáles; un pago que no correspondía no abre nada', async () => {
    const { ledger, user } = await open({
      '2026-11': [
        entry({
          what: 'sena',
          amount: 50000,
          turns: [turn('r6', '2026-12-01', { amount: 20000 }), turn('r7', '2026-12-08', { amount: 30000 })],
        }),
        entry({ turns: [turn('r5', '2026-12-03')] }),
        entry({ what: 'sobrante', turns: [] }),
      ],
    });
    const many = await ledger.findByRole('button', { name: /Seña de 2 turnos/ });
    expect(many).toHaveAttribute('aria-expanded', 'false');
    await user.click(many);
    expect(many).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(ledger.getByRole('button', { name: 'Mar 1/12, 8 a 12 h · Gabinete $20.000' })).toBeInTheDocument();
    await user.click(ledger.getByRole('button', { name: 'Mar 8/12, 8 a 12 h · Gabinete $30.000' }));
    expect(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' })).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar' }));
    await user.click(many);
    expect(ledger.queryByRole('button', { name: /^Mar 1\/12/ })).not.toBeInTheDocument();

    const one = ledger.getByRole('button', { name: /Turno del jue 3\/12/ });
    expect(one).not.toHaveAttribute('aria-expanded');
    await user.click(one);
    expect(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' })).toBeInTheDocument();
    expect(ledger.getByText(/Pago que no correspondía/).closest('button')).toBeNull();
  });

  it('muestra de a 20, y con más de 10 se busca por nombre, sin importar tildes', async () => {
    const many = [
      ...Array.from({ length: 41 }, () => entry()),
      ...Array.from({ length: 2 }, () => entry({ tenant: { id: 'u2', name: 'Martín Ruiz' } })),
    ];
    const { ledger, user } = await open({ '2026-11': many, '2026-10': many.slice(-10) });
    expect(await ledger.findAllByRole('listitem')).toHaveLength(20);
    await user.click(ledger.getByRole('button', { name: 'Ver más · quedan 23' }));
    expect(ledger.getAllByRole('listitem')).toHaveLength(40);
    await user.click(ledger.getByRole('button', { name: 'Ver más · quedan 3' }));
    expect(ledger.getAllByRole('listitem')).toHaveLength(43);
    expect(ledger.queryByRole('button', { name: /^Ver más/ })).not.toBeInTheDocument();

    const search = ledger.getByLabelText('Buscar por nombre');
    await user.type(search, ' RUIZ martin');
    expect(ledger.getAllByRole('listitem')).toHaveLength(2);
    expect(total(ledger, 'Entró')).toBe('$2.580.000'); // el del mes entero
    await user.clear(search);
    await user.type(search, 'zzz');
    expect(ledger.getByText('En noviembre no hay nada de «zzz».')).toBeInTheDocument();
    // En un mes con diez o menos no hay buscador: lo escrito no esconde nada.
    await user.click(ledger.getByRole('button', { name: 'Mes anterior' }));
    expect(await ledger.findAllByRole('listitem')).toHaveLength(10);
    expect(ledger.queryByLabelText('Buscar por nombre')).not.toBeInTheDocument();
    await user.click(ledger.getByRole('button', { name: 'Mes siguiente' }));
    expect(ledger.getByLabelText('Buscar por nombre')).toHaveValue('zzz');
    await user.clear(ledger.getByLabelText('Buscar por nombre'));
    expect(ledger.getAllByRole('listitem')).toHaveLength(20);
  });

  it('si no carga, lo dice ahí, deja reintentar y no tapa lo demás', async () => {
    let fails = true;
    const { ledger, user } = await open(
      {},
      {
        'GET /payments/history': () =>
          fails
            ? [400, { error: { message: 'No se pudo.' } }]
            : [200, { month: '2026-11', ...monthData([entry()]) }],
      },
    );
    expect(await ledger.findByRole('alert')).toHaveTextContent('No se pudo.');
    expect(screen.getByRole('heading', { name: /^Saldos pendientes/ })).toBeInTheDocument();
    fails = false;
    await user.click(ledger.getByRole('button', { name: 'Reintentar' }));
    expect(await ledger.findByRole('button', { name: /Turno del jue 3\/12/ })).toBeInTheDocument();
    expect(ledger.queryByRole('alert')).not.toBeInTheDocument();
  });
});
