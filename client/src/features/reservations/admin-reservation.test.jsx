import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW } from '../../test/fixtures.js';
import { adminApi, detail } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026 a las 10:00
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pay = (kind, method, amount) => ({ kind, method, amount, status: 'aprobado' });
const turn = (over) => detail({ date: '2026-12-10', ...over });

/** La administradora abre esa reserva desde la agenda. state.r: lo que contesta la API, si cambia después. */
async function open(r, over = {}) {
  const state = { r };
  const fetch = mockApi(adminApi({ 'GET /bookings/r5': () => [200, { reservation: state.r }], ...over }));
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  const slot = await screen.findByRole('button', { name: /reserva de Laura Gómez/ }, { timeout: 4000 });
  await user.click(slot);
  const box = within(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' }));
  const sent = (path) =>
    fetch.mock.calls.filter(([url]) => url.endsWith(path)).map(([, o]) => JSON.parse(o.body));
  return { user, state, sent, box };
}

describe('cancelar una reserva, para la administradora', () => {
  const openCancel = async (r, over) => {
    const t = await open(r, over);
    await t.user.click(await t.box.findByRole('button', { name: 'Cancelar reserva' }));
    return { ...t, text: () => screen.getByRole('dialog', { name: 'Cancelar reserva' }).textContent };
  };

  it.each([
    [
      'por Mercado Pago',
      [pay('total', 'mp', 40000)],
      'todo lo abonado ($40.000) y se le avisa por mail.Vuelve solo por Mercado Pago: no tenés que hacer nada.',
    ],
    [
      'en efectivo',
      [pay('total', 'efectivo', 40000)],
      'Lo cobraste en efectivo: devolvéselo en mano y después marcalo en Pagos.',
    ],
    [
      'de las dos maneras',
      [pay('sena', 'mp', 12000), pay('saldo', 'efectivo', 28000)],
      'Por Mercado Pago vuelven solos $12.000. Los otros $28.000 los cobraste en efectivo: devolvéselos en mano',
    ],
    [
      'de las dos maneras, y ya se le había devuelto una parte',
      [pay('sena', 'mp', 30000), pay('saldo', 'efectivo', 30000)],
      'Lo que pagó por Mercado Pago vuelve solo. Lo que cobraste en efectivo, devolvéselo en mano',
    ],
  ])('pagada %s: dice qué vuelve solo y qué devuelve ella', async (_how, payments, text) => {
    const t = await openCancel(turn({ paid: 40000, payments }));
    expect(t.text()).toContain(text);
  });

  it('si todavía no pagó nada, no habla de devoluciones', async () => {
    const hold = { status: 'pendiente_pago', holdUntil: '2026-11-25T13:10:00Z', paid: 0, payments: [] };
    const t = await openCancel(turn(hold), {
      'POST /bookings/r5/cancel': () => [200, { refund: { amount: 0 } }],
    });
    expect(t.text()).toContain('Todavía no pagó nada. Se le avisa por mail que la cancelaste.');
    expect(t.text()).not.toMatch(/devuelve|\$0/);
    await t.user.click(screen.getByRole('button', { name: 'Cancelar reserva' }));
    expect(await screen.findByText(/Se le avisó por mail/)).toBeInTheDocument();
    expect(t.sent('/r5/cancel')).toEqual([{ refund: 0 }]);
  });

  it('si entró un pago mientras miraba, ve el monto nuevo antes de confirmarlo', async () => {
    const t = await openCancel(turn({ paid: 12000, payments: [pay('sena', 'mp', 12000)] }), {
      'POST /bookings/r5/cancel': ({ refund }) => {
        t.state.r = turn({ paid: 40000, payments: [pay('sena', 'mp', 12000), pay('saldo', 'mp', 28000)] });
        return refund === 40000
          ? [200, { refund: { amount: 40000 } }]
          : [409, { error: { message: 'Lo que se devuelve cambió mientras mirabas.' } }];
      },
    });
    await t.user.click(screen.getByRole('button', { name: 'Cancelar reserva' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('cambió mientras mirabas');
    await waitFor(() => expect(t.text()).toContain('todo lo abonado ($40.000)'));
    await t.user.click(screen.getByRole('button', { name: 'Cancelar reserva' }));
    expect(await screen.findByText('Reserva cancelada. Se le avisó por mail.')).toBeInTheDocument();
  });

  it('si la profesional la canceló recién, vuelve al detalle y se ve qué pasó', async () => {
    const t = await openCancel(turn(), {
      'POST /bookings/r5/cancel': () => {
        t.state.r = turn({ status: 'cancelada', cancel: { rule: 'Canceló ella.', refund: 0 } });
        return [400, { error: { message: 'Esta reserva ya no se puede cancelar.' } }];
      },
    });
    await t.user.click(screen.getByRole('button', { name: 'Cancelar reserva' }));
    expect(await screen.findByText('Cancelada')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('ya no se puede cancelar');
    expect(screen.queryByRole('button', { name: 'Cancelar reserva' })).not.toBeInTheDocument();
  });

  it('el error de un paso no pasa al siguiente', async () => {
    const t = await open(turn(), {
      'POST /bookings/r5/balance': () => [500, { error: { message: 'No se pudo registrar.' } }],
    });
    await t.user.click(await t.box.findByRole('button', { name: /Registrar saldo/ }));
    await t.user.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await t.user.click(screen.getByRole('button', { name: 'Volver' }));
    await t.user.click(screen.getByRole('button', { name: 'Cancelar reserva' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('cambiar de consultorio, para la administradora', () => {
  const slot = (date) => ({ date, start: 480, end: 720 });
  const moving = async (r, prices) => {
    const t = await open(r, {
      'GET /bookings/r5/box-prices': () => [200, { prices }],
      'POST /bookings/r5/reschedule': (to) => [200, { reservation: { ...r, ...to, needsAnswer: false } }],
    });
    await t.user.click(await t.box.findByRole('button', { name: 'Cambiar de día' }));
    const box = within(screen.getByRole('dialog', { name: 'Cambiar de día' }));
    const pick = async (day, name) =>
      t.user.click(within((await box.findByText(day)).closest('.move-day')).getByRole('radio', { name }));
    return { ...t, box, pick, change: box.getByRole('button', { name: 'Cambiar' }) };
  };

  it('tiene que contestar por qué: no viene contestado, y hasta que no lo diga no se puede cambiar', async () => {
    const t = await moving(turn({ date: '2026-11-26' }), { b1: 40000, b2: 60000 });
    await t.pick(/26 de noviembre · mismo día/, 'Box 2 · 08:00 a 12:00');
    const problem = await t.box.findByRole('radio', { name: 'Hubo un problema' });
    expect(problem).not.toBeChecked();
    expect(t.box.queryByText(/Le llega un mail/)).not.toBeInTheDocument();
    expect(t.change).toBeDisabled();
    await t.user.click(problem);
    expect(t.change).toBeEnabled();
    // En otro día del mismo consultorio vale lo que contestó; en el que tenía no se pregunta.
    await t.pick('Viernes 27 de noviembre', 'Box 2 · 08:00 a 12:00');
    expect(t.change).toBeEnabled();
    await t.pick('Viernes 27 de noviembre', 'Box 1 · 08:00 a 12:00');
    expect(t.box.queryByText('¿Por qué lo cambiás?')).not.toBeInTheDocument();
    expect(t.change).toBeEnabled();
  });

  // La había pasado del Box 2 ($40.000) al Box 1 ($30.000) por un problema, y todavía no respondió.
  const waiting = turn({
    date: '2026-11-26',
    total: 30000,
    paid: 30000,
    needsAnswer: true,
    boxChange: { status: 'pendiente', from: { box: 'b2', ...slot('2026-11-26'), total: 40000 } },
  });

  it('si la vuelve a donde estaba, recupera el precio y no hay nada que preguntarle', async () => {
    const t = await moving(waiting, { b1: 30000, b2: 40000 });
    await t.pick(/26 de noviembre · mismo día/, 'Box 2 · 08:00 a 12:00');
    expect(await t.box.findByText(/el turno vuelve a salir/)).toHaveTextContent('$40.000');
    expect(t.box.getByText(/Queda como lo había reservado: no tiene que confirmar nada/)).toBeInTheDocument();
    expect(t.box.queryByText('¿Por qué lo cambiás?')).not.toBeInTheDocument();
    await t.user.click(t.change);
    expect(await screen.findByText(/Listo: el turno cambió\. Le mandamos el detalle/)).toBeInTheDocument();
    expect(t.sent('/r5/reschedule')).toEqual([{ boxId: 'b2', ...slot('2026-11-26'), newTotal: 40000 }]);
  });

  it('a su consultorio pero otro día: recupera el precio y sí se pregunta por qué', async () => {
    const t = await moving(waiting, { b1: 30000, b2: 40000 });
    await t.pick('Viernes 27 de noviembre', 'Box 2 · 08:00 a 12:00');
    await t.user.click(await t.box.findByRole('radio', { name: 'Hubo un problema' }));
    expect(t.box.queryByText(/no se le cobra de más/)).not.toBeInTheDocument();
    await t.user.click(t.change);
    await waitFor(() =>
      expect(t.sent('/r5/reschedule')).toEqual([
        { boxId: 'b2', ...slot('2026-11-27'), newTotal: 40000, requested: false },
      ]),
    );
  });

  it('si lo adelanta en el mismo consultorio, avisa que la profesional conserva la anticipación', async () => {
    const t = await moving(turn({ date: '2026-11-30' }), {});
    await t.pick('Viernes 27 de noviembre', 'Box 1 · 08:00 a 12:00');
    expect(t.box.getByText(/Queda más cerca: si Laura lo cancela/)).toBeInTheDocument();
    await t.pick('Martes 1 de diciembre', 'Box 1 · 08:00 a 12:00');
    expect(t.box.queryByText(/Queda más cerca/)).not.toBeInTheDocument();
  });
});

describe('«Ya la devolví», desde la reserva cancelada', () => {
  it('pregunta antes, con el monto: le sale un mail y no se puede deshacer', async () => {
    const cancel = {
      at: NOW.toISOString(),
      by: 'tenant',
      refund: 20000,
      rule: 'Se devuelve todo.',
      refunded: false,
    };
    const marked = vi.fn(() => [
      200,
      { reservation: turn({ status: 'cancelada', cancel: { ...cancel, refunded: true } }) },
    ]);
    const { user, box } = await open(turn({ status: 'cancelada', cancel }), {
      'POST /bookings/r5/refunded': marked,
    });
    await user.click(await box.findByRole('button', { name: 'Ya la devolví' }));
    const ask = within(await screen.findByRole('dialog', { name: 'Registrar la devolución' }));
    expect(ask.getByText(/¿Ya le devolviste/)).toHaveTextContent('¿Ya le devolviste $20.000 a Laura Gómez?');
    expect(marked).not.toHaveBeenCalled();
    await user.click(ask.getByRole('button', { name: 'Sí, ya la devolví' }));
    expect(await screen.findByText(/Devolución de \$20\.000 registrada/)).toBeInTheDocument();
    expect(marked).toHaveBeenCalledTimes(1);
  });
});
