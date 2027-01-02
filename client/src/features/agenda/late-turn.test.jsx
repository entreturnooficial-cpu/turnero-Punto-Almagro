import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, TODAY, settings, tenantApi } from '../../test/fixtures.js';
import { adminAgendaFor, adminApi } from '../../test/admin-fixtures.js';

/* Cargar un turno que ya pasó. "Hoy" es el miércoles 25/11/2026 a las 10:00. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** La agenda con lo vacío que ya empezó marcado como pasado, igual que la API. Hoy, el Box 2 está vacío desde las 8. */
const agenda = (_b, q) => {
  const a = adminAgendaFor(q);
  const asPast = (date) => (it) =>
    it.kind === 'libre' ? { ...it, past: date < TODAY || (date === TODAY && it.start < 600) } : it;
  for (const d of a.days)
    for (const box of Object.keys(d.boxes)) d.boxes[box] = d.boxes[box].map(asPast(d.date));
  return [200, a];
};
const calls = (fetch, method, path) =>
  fetch.mock.calls.filter(([url, o]) => (o.method ?? 'GET') === method && url.split('?')[0].endsWith(path));

/** Lo que se pida ahí de ahora en más no contesta hasta que se llame a lo que devuelve. */
function hold(path) {
  const answer = globalThis.fetch;
  let finish;
  const wait = new Promise((done) => (finish = done));
  vi.stubGlobal('fetch', async (...args) => {
    if (args[0].split('?')[0].endsWith(path)) await wait;
    return answer(...args);
  });
  return finish;
}

/** Abre la agenda ahí y toca ese turno. answer: lo que contesta la API al cargarlo. */
async function open(path, slot, { answer = [201, { reservation: { id: 'r9' } }], rules = {}, ...over } = {}) {
  const fetch = mockApi(
    adminApi({
      'GET /agenda': agenda,
      'GET /settings': () => [200, { settings: { ...settings, ...rules } }],
      'POST /bookings/admin': () => answer,
      ...over,
    }),
  );
  const { router } = renderApp(`/admin/agenda/${path}`);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: slot }));
  const dialog = within(await screen.findByRole('dialog'));
  const who = await dialog.findByRole('combobox', { name: 'Profesional' });
  const fill = async (charge) => {
    await user.selectOptions(who, 'Laura Gómez · Psicóloga');
    await user.click(dialog.getByRole('radio', { name: charge }));
  };
  return { fetch, router, user, dialog, who, fill, ok: dialog.getByRole('button', { name: 'Cargarlo' }) };
}
const PAST = 'todos?vista=dia&dia=2026-11-24';
const SLOT = 'Cargar turno en Box 1 de 08:00 a 12:00';

describe('cargar un turno que ya pasó', () => {
  it('se toca, se elige quién vino y qué pagó, y se carga', async () => {
    const t = await open(PAST, SLOT);
    expect(screen.getByRole('dialog', { name: 'Cargar un turno que ya pasó' })).toBeInTheDocument();
    expect(t.dialog.getByText(/Box 1 · Martes 24 de noviembre · 08:00 a 12:00/)).toBeInTheDocument();
    expect(screen.getByText('Vacío')).toBeInTheDocument(); // abajo, qué es lo punteado en un día que ya pasó
    expect(t.who).toHaveDisplayValue('Elegí a quién');
    for (const option of t.dialog.getAllByRole('radio')) expect(option).not.toBeChecked();
    expect(t.ok).toBeDisabled();
    await t.fill(/^Todo/);
    await t.user.click(t.ok);
    expect(
      await screen.findByText('Turno cargado para Laura Gómez. Se le avisó por mail.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Lo que mostraba la ventana va también: si el precio ya no es ese, la API no lo carga.
    expect(JSON.parse(calls(t.fetch, 'POST', '/bookings/admin')[0][1].body)).toEqual({
      tenantId: 'u1',
      boxId: 'b1',
      date: '2026-11-24',
      start: 480,
      end: 720,
      charge: 'total',
      method: 'efectivo',
      late: true,
      total: 40000,
      deposit: 12000,
    });
  });

  it('uno en curso dice que ya empezó', async () => {
    await open('todos?vista=dia', 'Cargar turno en Box 2 de 08:00 a 10:00');
    expect(screen.getByRole('dialog', { name: 'Cargar un turno que ya empezó' })).toBeInTheDocument();
    expect(screen.getByText('Sin publicar')).toBeInTheDocument(); // abajo, qué es lo punteado
  });

  it.each([
    ['todos', 'todos?vista=semana'],
    ['uno', 'b1'],
  ])('desde la semana también: %s', async (_what, path) => {
    const t = await open(path, 'Cargar turno en Box 1 el Martes 24 de noviembre de 08:00 a 12:00');
    expect(t.dialog.getByText(/Box 1 · Martes 24 de noviembre · 08:00 a 12:00/)).toBeInTheDocument();
  });

  it('dice lo que pasa: si queda debiendo, cómo lo paga y que hasta entonces no reserva', async () => {
    const text = (t) => t.dialog.getByText(/^Suma en su ficha/).textContent;
    const base = 'Suma en su ficha y en el Resumen, y queda para facturar en noviembre. Le llega un mail.';
    const t = await open(PAST, SLOT, { rules: { maxBalances: 2 } });
    expect(text(t)).toBe(base);
    await t.fill('Todavía nada');
    expect(text(t)).toBe(
      `${base} Lo que falta ($40.000) lo puede pagar por Mercado Pago desde Mis reservas. Hasta que lo pague no puede reservar otro.`,
    );
    await t.fill(/^Seña/);
    expect(text(t)).toContain('Lo que falta ($28.000) lo puede pagar');
    await t.fill(/^Todo/);
    expect(text(t)).toBe(base);
  });

  it.each([
    ['null', null],
    ['sin el dato', undefined],
  ])(
    'sin tope de saldos (%s) no dice que no puede reservar; ni uno de otro mes, que suma',
    async (_n, maxBalances) => {
      const t = await open('todos?vista=dia&dia=2026-10-27', SLOT, { rules: { maxBalances } });
      await t.fill('Todavía nada');
      expect(t.dialog.getByText(/^Suma en su ficha/)).toHaveTextContent(
        /^Suma en su ficha y queda para facturar en octubre\. Le llega un mail\. Lo que falta \(\$40\.000\) lo puede pagar por Mercado Pago desde Mis reservas\.$/,
      );
    },
  );

  it('uno de hace casi un año dice de cuál es el mes: si no, parece el que viene', async () => {
    const t = await open('todos?vista=dia&dia=2025-12-09', SLOT);
    expect(t.dialog.getByText(/^Suma en su ficha/)).toHaveTextContent(
      'Suma en su ficha y queda para facturar en diciembre de 2025. Le llega un mail.',
    );
  });

  it('sin el Mercado Pago conectado no dice que lo que falta se paga por ahí: se lo tiene que pagar en mano', async () => {
    const t = await open(PAST, SLOT, { rules: { canCharge: false, maxBalances: 0 } });
    await t.fill(/^Seña/);
    expect(t.dialog.getByText(/^Suma en su ficha/)).toHaveTextContent(
      'Lo que falta ($28.000) te lo tiene que pagar en mano: tu Mercado Pago no está conectado. Hasta que lo pague no puede reservar otro.',
    );
    expect(t.dialog.queryByText(/por Mercado Pago/)).not.toBeInTheDocument();
  });

  describe('el aviso de después, para uno', () => {
    const TOLD = '. Se le avisó por mail.';
    const FAILED = ', pero el mail no salió: avisale vos.';
    const AGAIN = ' Ya le habías facturado esos días: este turno va en otra factura, desde Facturación.';
    const PICK = ' Para facturarlo, elegí septiembre en Facturación.';
    const LAST_YEAR = 'Para facturarlo, elegí diciembre de 2025 en Facturación.';

    it.each([
      ['del mes pasado, que es donde abre Facturación: nada más', '2026-10-27', {}, TOLD],
      ['de antes: qué mes elegir ahí', '2026-09-29', { mailed: true }, TOLD + PICK],
      ['de hace casi un año: también de qué año', '2025-12-09', {}, `${TOLD} ${LAST_YEAR}`],
      ['que ya se le había facturado: que va en otra', '2026-11-24', { invoiced: true }, TOLD + AGAIN],
      ['de antes que ya se le había facturado', '2026-09-29', { invoiced: true }, TOLD + AGAIN],
      ['si el mail no salió: que le avise ella', '2026-11-24', { mailed: false }, FAILED],
      ['de antes, si el mail no salió', '2026-09-29', { mailed: false }, FAILED + PICK],
    ])('%s', async (_which, day, result, text) => {
      const answer = [201, { reservation: { id: 'r9' }, ...result }];
      const t = await open(`todos?vista=dia&dia=${day}`, SLOT, { answer });
      await t.fill(/^Todo/);
      await t.user.click(t.ok);
      const notice = await screen.findByText(`Turno cargado para Laura Gómez${text}`);
      expect(notice.closest('.toast')).toHaveClass(result.mailed === false ? 'error' : 'ok');
    });
  });

  it('mientras se carga no se puede cerrar: «Cancelar» no lo frenaba, y no se enteraba de cómo había salido', async () => {
    const message = 'Ese horario ya no está vacío. Mirá la agenda: puede que ya lo hayas cargado.';
    const t = await open(PAST, SLOT, { answer: [409, { error: { code: 'CONFLICT', message } }] });
    const finish = hold('/bookings/admin');
    await t.fill(/^Todo/);
    await t.user.click(t.ok);
    for (const name of ['Cancelar', 'Cerrar']) expect(t.dialog.getByRole('button', { name })).toBeDisabled();
    await t.user.keyboard('{Escape}');
    await act(() => t.router.navigate(-1)); // «atrás», en el celular
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    finish();
    expect(await t.dialog.findByRole('alert')).toHaveTextContent(message);
    await t.user.click(t.dialog.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('apenas se cargó se cierra y lo dice, aunque la agenda tarde en llegar de nuevo', async () => {
    const t = await open(PAST, SLOT);
    await t.fill(/^Todo/);
    hold('/agenda');
    await t.user.click(t.ok);
    expect(await screen.findByText(/^Turno cargado para Laura Gómez/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si el precio cambió con la ventana abierta, lo dice, muestra el nuevo y deja cargarlo con ese', async () => {
    let price = 10000;
    const sent = [];
    const message = 'El precio cambió recién: ahora el turno sale $48.000. Revisalo.';
    const t = await open(PAST, SLOT, {
      'GET /agenda': (body, q) => {
        const [status, a] = agenda(body, q);
        return [status, { ...a, boxes: a.boxes.map((b) => ({ ...b, pricePerHour: price })) }];
      },
      'POST /bookings/admin': ({ total }) => {
        sent.push(total);
        return total === price * 4 ? [201, { reservation: { id: 'r9' } }] : [409, { error: { message } }];
      },
    });
    await t.fill('Todo · $40.000');
    price = 12000;
    await t.user.click(t.ok);
    expect(await t.dialog.findByRole('alert')).toHaveTextContent(message);
    expect(await t.dialog.findByRole('radio', { name: 'Todo · $48.000' })).toBeChecked();
    await t.user.click(t.ok);
    expect(await screen.findByText(/^Turno cargado para Laura Gómez/)).toBeInTheDocument();
    expect(sent).toEqual([40000, 48000]);
  });

  it('si otra persona lo cargó recién, lo dice y trae la agenda de nuevo', async () => {
    const message = 'Ese horario ya no está vacío. Mirá la agenda: puede que ya lo hayas cargado.';
    const t = await open(PAST, SLOT, { answer: [409, { error: { code: 'CONFLICT', message } }] });
    const before = calls(t.fetch, 'GET', '/agenda').length;
    await t.fill(/^Todo/);
    await t.user.click(t.ok);
    expect(await t.dialog.findByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(calls(t.fetch, 'GET', '/agenda').length).toBeGreaterThan(before));
  });

  it('hasta un año para atrás, y ahí dice de qué año es', async () => {
    mockApi(adminApi({ 'GET /agenda': agenda }));
    const { router } = renderApp('/admin/agenda/todos?vista=dia&dia=2025-11-24');
    expect(await screen.findByRole('heading', { name: 'Lunes 24 de noviembre' })).toBeInTheDocument();
    expect(await screen.findAllByText('8 a 12 h')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^Cargar turno/ })).not.toBeInTheDocument();
    await router.navigate('/admin/agenda/todos?vista=dia&dia=2025-11-25');
    await userEvent.setup().click(await screen.findByRole('button', { name: SLOT }));
    expect(screen.getByText(/Martes 25 de noviembre de 2025 · 08:00/)).toBeInTheDocument();
  });

  it('la profesional no lo ve: en su agenda lo que pasó no se toca', async () => {
    mockApi(tenantApi({ 'GET /agenda': agenda }));
    renderApp('/agenda/b1?vista=dia&dia=2026-11-24');
    expect(await screen.findByText('8 a 12 h')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /8 a 12|08:00 a 12:00/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cargar/)).not.toBeInTheDocument();
  });
});
