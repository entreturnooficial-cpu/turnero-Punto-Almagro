import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
  vi.setSystemTime(NOW); // se mira octubre de 2026
  downloadInvoicePdf.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const item = (date) => ({ date, space: 'Consultorio', start: 480, end: 720, hours: 4, amount: 60000 });
const row = (id, name, over = {}) => ({
  tenant: { id, name, cuit: '27123456780', ivaCondition: 'monotributo' },
  amount: 60000,
  unpaid: 0,
  hours: 4,
  reservations: [`${id}-r1`],
  items: [item('2026-10-06')],
  missing: null,
  invoice: null,
  billed: [],
  ...over,
});
const laura = row('u1', 'Laura Gómez', { amount: 120000, hours: 8, reservations: ['r1', 'r2'] });
const martin = row('u2', 'Martín Ruiz', { unpaid: 50000 });
const carla = row('u3', 'Carla Benítez');
const sofia = row('u4', 'Sofía Medina');
const THREE = [laura, martin, carla];

const nothing = {
  period: '2026-10',
  emitidas: [],
  rechazadas: [],
  inciertas: [],
  revisar: [],
  faltan: [],
  sinIntentar: [],
};
let number = 0;
const issued = (tenantId, over) => ({
  tenantId,
  id: `f${++number}`,
  period: '2026-10',
  pointOfSale: 4,
  number,
  ...over,
});
/** Le sale a la que se pidió. */
const good = (body) => [200, { ...nothing, emitidas: [issued(body.tenant)] }];

/** Facturación con esas filas. answer(pedido, cuántos van): lo que contesta cada «Facturar». table: para demorarlas. */
async function open(rows = THREE, answer = good, { mode = 'real', table = (x) => x, ...over } = {}) {
  number = 0;
  const bodies = [];
  const state = { rows };
  const fetch = mockApi(
    adminApi({
      'GET /invoices': async () => [200, { mode, period: '2026-10', rows: await table(state.rows), ...over }],
      'POST /invoices/run': (body) => {
        bodies.push(body);
        return answer(body, bodies.length);
      },
    }),
  );
  const app = renderApp('/admin/facturacion');
  await screen.findByText(rows[0].tenant.name);
  const user = userEvent.setup();
  const button = () => screen.queryByRole('button', { name: /^Facturar a \d+ profesionales/ });
  /** Abre la ventana y devuelve lo de adentro. */
  const ask = async () => {
    await user.click(button());
    return within(screen.getByRole('dialog', { name: /^Facturar a \d+ profesionales$/ }));
  };
  /** La abre y confirma. */
  const go = async () => {
    const dialog = await ask();
    await user.click(dialog.getByRole('button', { name: /^Sí, facturar/ }));
  };
  const views = () => fetch.mock.calls.filter(([url]) => String(url).includes('/invoices?')).length;
  return { ...app, user, state, bodies, button, ask, go, views };
}
const dialog = () => screen.queryByRole('dialog');
/** Los renglones de la ventana, como se leen. */
const lines = () =>
  within(dialog())
    .getAllByRole('listitem')
    .map((li) => li.textContent);
const ended = () => screen.findByRole('dialog', { name: 'Cómo salieron' });

describe('«Facturar a todas»: el botón', () => {
  it('dice a cuántas y cuánto, y abajo quién queda afuera y por qué', async () => {
    const { button } = await open([...THREE, row('u5', 'Diego Sosa', { missing: 'domicilio fiscal' })]);
    expect(button()).toHaveTextContent('Facturar a 3 profesionales · $240.000');
    expect(screen.getByText('Diego Sosa queda afuera: le falta el domicilio fiscal.')).toBeInTheDocument();
    // El de cada una sigue estando.
    expect(screen.getAllByRole('button', { name: 'Facturar' })).toHaveLength(4);
  });

  it.each([
    ['una sola', [laura, row('u5', 'Diego Sosa', { missing: 'CUIT' })], {}],
    ['ARCA apagada', THREE, { mode: 'apagado' }],
    ['faltan datos del consultorio', THREE, { emitterMissing: 'CUIT' }],
  ])('no aparece si %s', async (_why, rows, options) => {
    const { button } = await open(rows, good, options);
    expect(button()).toBeNull();
    expect(screen.queryByText(/queda afuera/)).not.toBeInTheDocument();
  });
});

describe('«Facturar a todas»: la ventana', () => {
  it('muestra a cada una con lo suyo, el total y qué clase de factura es; «Volver» no hace nada', async () => {
    const doubt = row('u6', 'Nicolás Herrera', {
      amount: 0,
      reservations: [],
      invoice: {
        id: 'f9',
        status: 'incierta',
        period: '2026-10',
        amount: 40000,
        hours: 2.5,
        reservations: ['x1'],
        items: [item('2026-10-20')],
      },
    });
    const { user, ask, bodies } = await open([laura, martin, doubt]);
    const window = await ask();
    expect(lines()).toEqual([
      'Nicolás Herrera$40.0001 turno · 2 h 30 minQuedó en duda: primero se le pregunta a ARCA si ya salió, para no hacerla dos veces.',
      'Laura Gómez$120.0002 turnos · 8 horas',
      'Martín Ruiz$60.0001 turno · 4 horas$50.000 sin cobrar',
    ]);
    expect(window.getByText('Total').closest('p')).toHaveTextContent('Total$220.000');
    expect(
      window.getByText(/^Son facturas reales: una vez emitidas no se pueden borrar/),
    ).toBeInTheDocument();
    expect(document.activeElement).toBe(dialog()); // no en el botón: un Enter de más no factura
    await user.click(window.getByRole('button', { name: 'Volver' }));
    expect(dialog()).toBeNull();
    expect(bodies).toEqual([]);
  });

  it('en modo prueba lo dice', async () => {
    const { ask } = await open(THREE, good, { mode: 'prueba' });
    expect((await ask()).getByText('Modo prueba: no valen fiscalmente.')).toBeInTheDocument();
  });

  it('arriba de la lista dice de qué fechas son; si no es un mes entero, que son solo esas', async () => {
    const { ask, user } = await open();
    const window = await ask();
    const text = window.getByText('Turnos de octubre de 2026.');
    expect(text.compareDocumentPosition(window.getByRole('list'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await user.click(window.getByRole('button', { name: 'Volver' }));
    for (const field of ['Desde', 'Hasta'])
      fireEvent.change(screen.getByLabelText(field), { target: { value: '2026-10-11' } });
    await screen.findByText('Laura Gómez');
    expect((await ask()).getByText('Solo los turnos del 11/10/2026.')).toBeInTheDocument();
  });

  it('el segundo toque de un doble clic para abrirla no factura', async () => {
    const { ask, bodies } = await open();
    const confirm = (await ask()).getByRole('button', { name: 'Sí, facturar a las 3' });
    fireEvent.click(confirm, { detail: 2 });
    expect(bodies).toEqual([]);
    fireEvent.click(confirm, { detail: 1 });
    fireEvent.click(confirm, { detail: 1 }); // dos toques seguidos: una sola vez
    await ended();
    expect(bodies.map((b) => b.tenant)).toEqual(['u1', 'u2', 'u3']);
  });
});

describe('«Facturar a todas»: mientras se hacen', () => {
  /** Ya confirmada, con cada pedido esperando a que se le conteste: answer(0) le contesta bien al primero. */
  async function running() {
    const waiting = [];
    const t = await open(THREE, (body) => new Promise((resolve) => waiting.push(() => resolve(good(body)))));
    const answer = async (i) => {
      await waitFor(() => expect(t.bodies).toHaveLength(i + 1));
      await act(async () => waiting[i]());
    };
    return { ...t, answer };
  }

  it('van de a una y en orden, cada renglón marcado, y al final dice cómo salieron', async () => {
    const t = await running();
    await t.go();
    const progress = within(dialog()).getByRole('status');
    expect(progress).toHaveTextContent(/^Facturando 1 de 3: Laura Gómez…$/);
    expect(progress.parentElement).toHaveTextContent('No cierres esta página hasta que termine.');
    expect(progress.parentElement).toHaveFocus(); // quien usa lector lo escucha
    expect(t.bodies).toHaveLength(1);

    await t.answer(0);
    await waitFor(() => expect(progress).toHaveTextContent('Facturando 2 de 3: Martín Ruiz…'));
    expect(lines()[0]).toBe('Laura Gómez$120.000Factura N.º 00004-00000001');
    expect(within(dialog()).getByText('Martín Ruiz').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(t.bodies).toHaveLength(2);
    await t.answer(1);
    const views = t.views();
    await t.answer(2);

    await ended();
    expect(lines()).toEqual([
      'Laura Gómez$120.000Factura N.º 00004-00000001',
      'Martín Ruiz$60.000Factura N.º 00004-00000002',
      'Carla Benítez$60.000Factura N.º 00004-00000003',
    ]);
    expect(within(dialog()).getByText('Listo: salieron las 3 facturas.')).toHaveFocus();
    await waitFor(() => expect(t.views()).toBe(views + 1)); // la tabla de atrás se pone al día
    // No baja una por una: las baja todas juntas quien quiera.
    expect(downloadInvoicePdf).not.toHaveBeenCalled();
    await t.user.click(within(dialog()).getByRole('button', { name: 'Descargar todas (PDF)' }));
    expect(downloadInvoicePdf).toHaveBeenCalledExactlyOnceWith(
      '/invoices/pdf',
      'Facturas octubre de 2026.pdf',
      { from: '2026-10-01', to: '2026-10-31' },
    );
    await t.user.click(within(dialog()).getByRole('button', { name: 'Listo' }));
    expect(dialog()).toBeNull();
  });

  it('no se cierra con la cruz, ni con Escape, ni con «atrás», ni tocando afuera', async () => {
    const t = await running();
    await act(() => t.router.navigate('/admin/pagos'));
    await act(() => t.router.navigate('/admin/facturacion'));
    await screen.findByText('Laura Gómez');
    await t.go();
    const still = () => {
      expect(screen.getByRole('dialog', { name: 'Facturando…' })).toBeInTheDocument();
      expect(t.router.state.location.pathname).toBe('/admin/facturacion');
    };
    await t.user.click(within(dialog()).getByRole('button', { name: 'Cerrar' }));
    still();
    await t.user.keyboard('{Escape}');
    still();
    await act(() => t.router.navigate(-1));
    still();
    fireEvent.mouseDown(document.querySelector('.modal-backdrop'));
    still();
    // Con el teclado no se sale a la página de atrás.
    for (const keys of ['{Shift>}{Tab}{/Shift}', '{Tab}', '{Shift>}{Tab}{/Shift}']) {
      await t.user.keyboard(keys);
      expect(document.activeElement).toHaveTextContent(/^Facturando 1 de 3/);
    }
    const leaves = () => fireEvent(window, new Event('beforeunload', { cancelable: true }));
    expect(leaves()).toBe(false); // recargar o cerrar: el navegador pregunta
    expect(within(dialog()).queryByRole('button', { name: /Volver|Listo|Sí/ })).toBeNull();
    for (const i of [0, 1, 2]) await t.answer(i);
    await ended();
    expect(leaves()).toBe(true);
    await act(() => t.router.navigate(-1)); // terminada, «atrás» la cierra
    await waitFor(() => expect(dialog()).toBeNull());
    expect(t.router.state.location.pathname).toBe('/admin/facturacion');
  });

  it('manda lo que mostró la ventana, aunque la tabla haya cambiado atrás', async () => {
    const t = await open();
    const window = await t.ask();
    t.state.rows = [{ ...laura, amount: 999, reservations: ['r1', 'r2', 'r3'] }, martin, carla];
    await act(() => t.qc.invalidateQueries());
    await screen.findByText('$999');
    expect(lines()[0]).toBe('Laura Gómez$120.0002 turnos · 8 horas');
    await t.user.click(window.getByRole('button', { name: 'Sí, facturar a las 3' }));
    await ended();
    const dates = { from: '2026-10-01', to: '2026-10-31' };
    expect(t.bodies).toEqual([
      { ...dates, tenant: 'u1', expected: { amount: 120000, reservations: ['r1', 'r2'] } },
      { ...dates, tenant: 'u2', expected: { amount: 60000, reservations: ['u2-r1'] } },
      { ...dates, tenant: 'u3', expected: { amount: 60000, reservations: ['u3-r1'] } },
    ]);
  });
});

describe('«Facturar a todas»: cómo salió cada una', () => {
  const FOUR = [laura, martin, carla, sofia];
  const who = (t) => t.bodies.map((b) => b.tenant);

  it.each([
    [
      'la rechaza ARCA',
      { rechazadas: [{ tenantId: 'u2', period: '2026-10', motivo: '10015: La CUIT no figura activa' }] },
      'ARCA rechazó la factura de Martín Ruiz: 10015: La CUIT no figura activa. Revisá eso y volvé a tocar «Facturar».',
    ],
    [
      'cambiaron sus turnos',
      { error: { codigo: 'cambio_desde_el_cartel', mensaje: 'No se facturó: cambiaron los turnos.' } },
      'No se facturó: cambiaron los turnos.',
    ],
    [
      'quedó para revisar',
      { revisar: [{ tenantId: 'u2', period: '2026-10' }] },
      'La factura de Martín Ruiz quedó para revisar: resolvela arriba, en «Para revisar con ARCA».',
    ],
  ])('si a una %s, sigue con las demás; la que no salió queda primera', async (_why, over, text) => {
    const t = await open(FOUR, (body) =>
      body.tenant === 'u2' ? [200, { ...nothing, ...over }] : good(body),
    );
    await t.go();
    await ended();
    expect(who(t)).toEqual(['u1', 'u2', 'u3', 'u4']);
    expect(lines()).toEqual([
      `Martín Ruiz$60.000${text}`,
      expect.stringMatching(/^Laura Gómez\$120\.000Factura N\.º/),
      expect.stringMatching(/^Carla Benítez\$60\.000Factura N\.º/),
      expect.stringMatching(/^Sofía Medina\$60\.000Factura N\.º/),
    ]);
    expect(screen.getByText('Salieron 3 de 4. Abajo dice qué pasó con la otra.')).toBeInTheDocument();
  });

  it('si ya no le queda nada en esas fechas, sigue con las demás', async () => {
    const gone = [404, { error: { code: 'NOT_FOUND', message: 'Esta persona no tiene turnos.' } }];
    const t = await open(FOUR, (body) => (body.tenant === 'u2' ? gone : good(body)));
    await t.go();
    await ended();
    expect(who(t)).toHaveLength(4);
    expect(lines()[0]).toBe('Martín Ruiz$60.000Esta persona no tiene turnos.');
  });

  it.each([
    [
      'hay una falla general',
      () => [200, { ...nothing, error: { codigo: 'sin_respuesta', mensaje: 'ARCA no respondió' } }],
      'ARCA no respondió.',
    ],
    [
      'queda en duda',
      () => [200, { ...nothing, inciertas: [{ tenantId: 'u2', period: '2026-10', number: 3 }] }],
      'ARCA no contestó y no se sabe si la factura de Martín Ruiz salió. En unos 3 minutos volvé a tocar «Facturar»: primero se lo pregunta, para no hacerla dos veces.',
    ],
    [
      'quedó en duda la de otra, de otras fechas',
      () => [
        200,
        {
          ...nothing,
          inciertas: [{ tenantId: 'u9', period: '2026-09', number: 3 }],
          sinIntentar: [{ tenantId: 'u2', motivo: 'Primero hay que confirmar la de Paula' }],
        },
      ],
      'No se facturó a Martín Ruiz. Primero hay que confirmar la de Paula.',
    ],
    [
      'se corta la conexión',
      () => {
        throw new TypeError('Failed to fetch');
      },
      'Se cortó la conexión y no se sabe si la factura de Martín Ruiz salió. Antes de volver a facturarle, fijate en la lista cómo quedó.',
    ],
    [
      'se cae el servidor',
      () => [502, { error: { message: 'x' } }],
      'Algo falló y no se sabe si la factura de Martín Ruiz salió. Antes de volver a facturarle, fijate en la lista cómo quedó.',
    ],
  ])('si %s, frena ahí y no intenta las que siguen', async (_why, bad, text) => {
    const t = await open(FOUR, (body) => (body.tenant === 'u2' ? bad() : good(body)));
    await t.go();
    await ended();
    expect(who(t)).toEqual(['u1', 'u2']);
    expect(lines()).toEqual([
      `Martín Ruiz$60.000${text}`,
      'Laura Gómez$120.000Factura N.º 00004-00000001',
      'Carla Benítez$60.000No se intentó.',
      'Sofía Medina$60.000No se intentó.',
    ]);
    expect(
      screen.getByText('Salió 1 de 4. Frenamos en la de Martín Ruiz, sin intentar las que faltaban.'),
    ).toBeInTheDocument();
  });

  it('si otra ventana se la ganó, lo dice y sigue', async () => {
    const t = await open(FOUR, (body) => (body.tenant === 'u2' ? [200, nothing] : good(body)));
    await t.go();
    await ended();
    expect(who(t)).toHaveLength(4);
    expect(lines()[0]).toBe(
      'Martín Ruiz$60.000Ya se le facturó, o se está haciendo desde otra ventana. Fijate en la lista.',
    );
  });

  it('si salió pero después falló algo, lo dice y frena', async () => {
    const error = { codigo: 'falla', mensaje: 'Algo falló en el sistema' };
    const t = await open(FOUR, (body) => [200, { ...nothing, emitidas: [issued(body.tenant)], error }]);
    await t.go();
    await ended();
    expect(who(t)).toEqual(['u1']);
    expect(lines()[0]).toBe('Laura Gómez$120.000Factura N.º 00004-00000001Algo falló en el sistema.');
  });

  it('si no salió ninguna no ofrece descargarlas', async () => {
    const t = await open(THREE, (body) => [
      200,
      { ...nothing, rechazadas: [{ tenantId: body.tenant, motivo: 'Dato mal' }] },
    ]);
    await t.go();
    await ended();
    expect(screen.getByText('Abajo dice qué pasó con cada una.')).toBeInTheDocument();
    expect(within(dialog()).queryByRole('button', { name: /Descargar/ })).toBeNull();
  });

  it('si frena, lo dice enseguida: no parece que siga con la próxima mientras se pone al día la tabla', async () => {
    let slow = false;
    const t = await open(
      FOUR,
      (body) => {
        if (body.tenant !== 'u2') return good(body);
        slow = true;
        return [502, { error: { message: 'x' } }];
      },
      { table: (rows) => (slow ? new Promise(() => {}) : rows) },
    );
    await t.go();
    await ended();
    expect(screen.getByText(/^Salió 1 de 4\. Frenamos en la de Martín Ruiz/)).toBeInTheDocument();
    expect(screen.queryByText(/^Facturando/)).not.toBeInTheDocument();
  });

  it('si el mail no salió lo dice en su renglón, que va primero', async () => {
    const t = await open(THREE, (body) => [
      200,
      { ...nothing, emitidas: [issued(body.tenant, { mailed: body.tenant !== 'u2' })] },
    ]);
    await t.go();
    await ended();
    expect(screen.getByText('Listo: salieron las 3 facturas.')).toBeInTheDocument();
    expect(lines()).toEqual([
      'Martín Ruiz$60.000Factura N.º 00004-00000002El mail no salió: mandale vos el PDF.',
      'Laura Gómez$120.000Factura N.º 00004-00000001',
      'Carla Benítez$60.000Factura N.º 00004-00000003',
    ]);
  });

  /** El primer pedido trae además esto de una que había quedado en duda; los demás salen bien. */
  const openWith = (also, rows = THREE) =>
    open(rows, (body, n) => {
      const [status, r] = good(body);
      return [status, n === 1 ? { ...r, ...also, emitidas: [...(also.emitidas ?? []), ...r.emitidas] } : r];
    });
  const valeria = { tenantId: 'u9', name: 'Valeria Paz', period: '2026-09' };
  const THAT_ONE = 'La factura de Valeria Paz de septiembre de 2026, que había quedado en duda,';

  it.each([
    [
      'la rechazó ARCA',
      { rechazadas: [{ ...valeria, motivo: '10036: La fecha está fuera de rango.' }] },
      `${THAT_ONE} no salió: ARCA la rechazó (10036: La fecha está fuera de rango). Elegí esas fechas y hacela de nuevo.`,
    ],
    [
      'quedó para revisar',
      { revisar: [valeria] },
      `${THAT_ONE} quedó para revisar: resolvela arriba, en «Para revisar con ARCA».`,
    ],
  ])('si a una que estaba en duda, de otras fechas, %s, no dice solo «Listo»', async (_why, also, text) => {
    const t = await openWith(also);
    await t.go();
    await ended();
    expect(screen.getByText('Salieron las 3 facturas, pero te queda otra por resolver:')).toHaveFocus();
    const told = screen.getByText(text);
    expect(told).toHaveClass('warn-text');
    expect(told.compareDocumentPosition(within(dialog()).getByRole('list'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING, // arriba de la lista: abajo no se vería
    );
    expect(lines()).toHaveLength(3);
    expect(lines().join()).not.toMatch(/Valeria/);
  });

  it('una de la misma persona, pero de otras fechas, no se confunde con la que se pidió', async () => {
    const rejected = { tenantId: 'u1', name: 'Laura Gómez', period: '2026-09', motivo: 'Dato mal' };
    const t = await openWith({ rechazadas: [rejected] });
    await t.go();
    await ended();
    expect(lines()[0]).toBe('Laura Gómez$120.000Factura N.º 00004-00000001');
    expect(
      screen.getByText(
        /^La factura de Laura Gómez de septiembre de 2026, .* no salió: .*\(Dato mal\)\. Elegí/,
      ),
    ).toBeInTheDocument();
  });

  it('cuenta las que se confirmaron de paso, y no vuelve a pedir la que ya salió con otra', async () => {
    const t = await open(THREE, (body, n) =>
      n === 1
        ? [
            200,
            {
              ...nothing,
              emitidas: [
                issued('u9', { period: '2026-09', name: 'Valeria Paz' }), // de otras fechas
                issued('u2'), // de la lista
                issued(body.tenant),
              ],
            },
          ]
        : good(body),
    );
    await t.go();
    await ended();
    expect(who(t)).toEqual(['u1', 'u3']);
    expect(lines()).toEqual([
      'Laura Gómez$120.000Factura N.º 00004-00000003',
      'Martín Ruiz$60.000Factura N.º 00004-00000002',
      'Carla Benítez$60.000Factura N.º 00004-00000004',
    ]);
    expect(screen.getByText('Listo: salieron las 3 facturas.')).toBeInTheDocument();
    expect(screen.getByText(`${THAT_ONE} salió: es la N.º 00004-00000001.`)).not.toHaveClass('warn-text');
  });

  it('si vence la sesión no pide ninguna más', async () => {
    const t = await open(THREE, () => [401, { error: { code: 'UNAUTHORIZED', message: 'Venció.' } }]);
    await t.go();
    await ended(); // en la página de verdad, acá ya la mandó a ingresar
    expect(screen.getByText('Venció.')).toBeInTheDocument();
    expect(who(t)).toEqual(['u1']);
  });

  it('si se va de la página, termina la que se estaba haciendo y no hace ninguna más', async () => {
    let finish;
    const t = await open(THREE, () => new Promise((resolve) => (finish = resolve)));
    await t.go();
    await waitFor(() => expect(t.bodies).toHaveLength(1));
    t.unmount();
    await act(async () => finish(good({ tenant: 'u1' })));
    await new Promise((done) => setTimeout(done, 20));
    expect(t.bodies).toHaveLength(1);
  });
});
