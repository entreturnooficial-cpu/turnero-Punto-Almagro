import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, settings } from '../../test/fixtures.js';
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
  const { router } = renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  const slot = await screen.findByRole('button', { name: /reserva de Laura Gómez/ }, { timeout: 4000 });
  await user.click(slot);
  const box = within(await screen.findByRole('dialog', { name: 'Reserva de Laura Gómez' }));
  const sent = (path) =>
    fetch.mock.calls.filter(([url]) => url.endsWith(path)).map(([, o]) => JSON.parse(o.body));
  return { user, state, sent, box, router };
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

describe('registrar el saldo, para la administradora', () => {
  it.each([true, false])('dice que puede pagarlo por Mercado Pago solo si es así: %s', async (canCharge) => {
    const t = await open(turn({ paid: 12000 }), {
      'GET /settings': () => [200, { settings: { ...settings, canCharge } }],
    });
    await t.user.click(await t.box.findByRole('button', { name: /^Registrar saldo/ }));
    const ask = screen.getByRole('dialog', { name: 'Registrar pago del saldo' });
    expect(ask).toHaveTextContent('te pagó en efectivo el saldo de $28.000?');
    expect(within(ask).queryAllByText(/por Mercado Pago/)).toHaveLength(canCharge ? 1 : 0);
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

describe('sacar un turno que cargó por error y que ya empezó', () => {
  const past = (over) =>
    detail({
      date: '2026-11-24',
      fulfilled: true,
      upcoming: false,
      byAdmin: true,
      paid: 40000,
      balance: 0,
      payments: [pay('total', 'efectivo', 40000)],
      ...over,
    });
  const late = (over) => past({ late: true, ...over });
  const removed = {
    status: 'cancelada',
    fulfilled: false,
    paid: 0,
    payments: [{ ...pay('total', 'efectivo', 40000), status: 'anulado' }],
    cancel: { rule: 'Se había cargado por error.', refund: 0 },
  };
  const button = (t) => t.box.queryByRole('button', { name: 'Sacar este turno' });
  const loaded = (t) => t.box.findByText('Abonado');

  it.each([
    ['en uno que cargó cuando ya había pasado', true, late()],
    ['también si queda debiendo', true, late({ paid: 0, balance: 40000, payments: [] })],
    ['también en uno que cargó antes de que empezara', true, past()],
    ['también mientras está en curso', true, past({ date: '2026-11-25', fulfilled: false })],
    ['no en uno que reservó la profesional', false, past({ byAdmin: false })],
    [
      'no si lo pagó por Mercado Pago',
      false,
      late({ payments: [pay('sena', 'efectivo', 20000), pay('saldo', 'mp', 20000)] }),
    ],
    ['no si ya lo sacó', false, late(removed)],
  ])('se ofrece %s', async (_when, offered, r) => {
    const t = await open(r);
    await loaded(t);
    expect(Boolean(button(t))).toBe(offered);
    expect(t.box.queryByRole('button', { name: 'Cancelar reserva' })).not.toBeInTheDocument();
  });

  it('si todavía no empezó no se ofrece: ese se cancela', async () => {
    const t = await open(past({ date: '2026-11-25', start: 660, fulfilled: false, upcoming: true }));
    expect(await t.box.findByRole('button', { name: 'Cancelar reserva' })).toBeInTheDocument();
    expect(button(t)).not.toBeInTheDocument();
  });

  it('pregunta qué pasa, lo saca y lo dice', async () => {
    const t = await open(late(), { 'POST /bookings/r5/remove-late': () => [200, { reservation: {} }] });
    await loaded(t);
    await t.user.click(button(t));
    const ask = screen.getByRole('dialog', { name: 'Sacar este turno' });
    expect(ask).toHaveTextContent('Box 1 · Martes 24 de noviembre · 08:00 a 12:00 de Laura Gómez.');
    expect(ask).toHaveTextContent(
      'Sale de la agenda, del Resumen y de lo que falta facturar. Los $40.000 en efectivo que le anotaste dejan de contar. A Laura Gómez le llega un mail.',
    );
    await t.user.click(within(ask).getByRole('button', { name: 'Sacar este turno' }));
    expect(await screen.findByText('Turno sacado. Se le avisó por mail.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si el mail no salió, lo dice', async () => {
    const t = await open(late(), {
      'POST /bookings/r5/remove-late': () => [200, { reservation: {}, mailed: false }],
    });
    await loaded(t);
    await t.user.click(button(t));
    await t.user.click(screen.getByRole('button', { name: 'Sacar este turno' }));
    const notice = await screen.findByText('Turno sacado, pero el mail no salió: avisale vos.');
    expect(notice.closest('.toast')).toHaveClass('error');
  });

  it('sin nada pagado no habla de plata; y si no se puede, dice por qué y queda ahí', async () => {
    const message = 'Ese turno ya está en una factura: primero anulala, desde Facturación.';
    const t = await open(late({ paid: 0, balance: 40000, payments: [] }), {
      'POST /bookings/r5/remove-late': () => [409, { error: { message } }],
    });
    await loaded(t);
    await t.user.click(button(t));
    const ask = screen.getByRole('dialog', { name: 'Sacar este turno' });
    expect(ask).toHaveTextContent(/facturar\. A Laura Gómez le llega un mail\./);
    await t.user.click(within(ask).getByRole('button', { name: 'Sacar este turno' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent(message);
    await t.user.click(within(ask).getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si ya lo había sacado en otra pestaña, vuelve al detalle y lo dice', async () => {
    const t = await open(late(), {
      'POST /bookings/r5/remove-late': () => {
        t.state.r = late(removed);
        return [409, { error: { message: 'Ese turno ya lo habías sacado.' } }];
      },
    });
    await loaded(t);
    await t.user.click(button(t));
    await t.user.click(screen.getByRole('button', { name: 'Sacar este turno' }));
    expect(await screen.findByText('Cancelada')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Ese turno ya lo habías sacado.');
    expect(screen.queryByRole('button', { name: 'Sacar este turno' })).not.toBeInTheDocument();
  });
});

describe('mientras lo hace, la ventana no se cierra', () => {
  const debt = turn({ paid: 0, balance: 40000, payments: [] });
  const paidLate = turn({ date: '2026-11-24', byAdmin: true, late: true, payments: [] });

  it.each([
    ['registrar el saldo', debt, 'balance', /^Registrar saldo/, 'Registrar'],
    ['cancelar', debt, 'cancel', 'Cancelar reserva', 'Cancelar reserva'],
    ['sacar el turno', paidLate, 'remove-late', 'Sacar este turno', 'Sacar este turno'],
  ])('%s: si no se pudo, lo ve', async (_what, r, path, action, ok) => {
    let finish;
    const wait = new Promise((done) => (finish = done));
    const t = await open(r, {
      [`POST /bookings/r5/${path}`]: () => wait.then(() => [500, { error: { message: 'No se pudo.' } }]),
    });
    await t.user.click(await t.box.findByRole('button', { name: action }));
    await t.user.click(screen.getByRole('button', { name: ok }));
    const dialog = within(screen.getByRole('dialog'));
    for (const name of ['Volver', 'Cerrar', ok]) expect(dialog.getByRole('button', { name })).toBeDisabled();
    await t.user.keyboard('{Escape}');
    await act(() => t.router.navigate(-1)); // «atrás», en el celular
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    finish();
    expect(await dialog.findByRole('alert')).toHaveTextContent('No se pudo.');
    await t.user.click(dialog.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('apenas terminó se cierra y lo dice, aunque lo demás tarde en llegar de nuevo', async () => {
    let slow = false;
    const t = await open(debt, {
      'POST /bookings/r5/balance': () => {
        slow = true;
        return [200, { reservation: {} }];
      },
      'GET /bookings/r5': () => (slow ? new Promise(() => {}) : [200, { reservation: debt }]),
    });
    await t.user.click(await t.box.findByRole('button', { name: /^Registrar saldo/ }));
    await t.user.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText('Saldo registrado. Se le avisó por mail.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

it('si la canceló la profesional, le cuenta la regla: no le habla como si hubiera cancelado ella', async () => {
  const cancel = (rule, refund) => ({ at: NOW.toISOString(), by: 'tenant', refund, rule, refunded: true });
  const rule = 'Cancelás con menos de 7 días de anticipación y pagaste el total: se devuelve el 50%.';
  const { box } = await open(turn({ status: 'cancelada', cancel: cancel(rule, 20000) }));
  expect(
    await box.findByText(
      /^Canceló con menos de 7 días de anticipación y había pagado el total: se devuelve el 50%\. Devolución: \$20\.000 \(ya devuelta\)\.$/,
    ),
  ).toBeInTheDocument();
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
    const refundLeft = { own: 20000, failed: 0 };
    const { user, box } = await open(turn({ status: 'cancelada', cancel, refundLeft }), {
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

  describe('con una parte pagada por Mercado Pago y otra en efectivo', () => {
    const cancel = {
      at: NOW.toISOString(),
      by: 'admin',
      refund: 40000,
      rule: 'Cancelado por la administración: se devuelve todo lo abonado.',
      refunded: false,
    };
    const opened = (refundLeft) =>
      open(turn({ status: 'cancelada', cancel, refundLeft }), {
        'POST /bookings/r5/refunded': () => [200, { reservation: {} }],
      });
    const FAILED =
      'Mercado Pago todavía no pudo devolver $12.000: lo sigue intentando solo. Está en Pagos, en «Devoluciones».';

    it.each([
      ['ya volvió', { own: 28000, failed: 0, done: 12000 }, '$12.000 ya se devolvieron.'],
      ['está saliendo', { own: 28000, failed: 0, done: 0 }, '$12.000 vuelven solos por Mercado Pago.'],
      ['no se pudo', { own: 28000, failed: 12000, done: 0 }, FAILED],
    ])('si lo de Mercado Pago %s, pregunta solo por lo que devuelve ella', async (_what, left, other) => {
      const { user, box } = await opened(left);
      const line = await box.findByText(/Devolución: \$40\.000 \(pendiente\)/);
      expect(line.textContent).toMatch(/ \$28\.000 se los devolvés vos\. /);
      expect(line.textContent.endsWith(other)).toBe(true);
      await user.click(box.getByRole('button', { name: 'Ya la devolví' }));
      const ask = within(await screen.findByRole('dialog', { name: 'Registrar la devolución' }));
      expect(ask.getByText(/¿Ya le devolviste/)).toHaveTextContent(
        '¿Ya le devolviste $28.000 a Laura Gómez?',
      );
      expect(ask.getByText(`Aparte, ${other}`)).toBeInTheDocument();
    });

    it.each([
      [{ own: 0, failed: 12000, done: 28000 }, FAILED],
      [{ own: 0, failed: 0, done: 28000 }, '$12.000 vuelven solos por Mercado Pago.'],
    ])('si lo de ella ya lo devolvió y falta lo otro, no ofrece nada: %o', async (left, other) => {
      const { box } = await opened(left);
      const line = await box.findByText(/Devolución: \$40\.000 \(pendiente\)/);
      expect(line.textContent.endsWith(`$28.000 ya se devolvieron. ${other}`)).toBe(true);
      expect(box.queryByRole('button', { name: 'Ya la devolví' })).not.toBeInTheDocument();
    });
  });

  it('la diferencia de un cambio de consultorio no se dice como pendiente: pudo haber vuelto ya', async () => {
    const from = { box: 'b2', date: '2026-12-10', start: 480, end: 720 };
    const moved = {
      at: NOW.toISOString(),
      by: 'admin',
      from,
      price: { from: 100000, to: 60000, refund: 40000 },
    };
    const { box } = await open(turn({ reschedules: [moved] }));
    expect(await box.findByText(/El precio pasó de \$100\.000 a \$60\.000/)).toHaveTextContent(
      'El precio pasó de $100.000 a $60.000 ($40.000 de diferencia a su favor).',
    );
  });
});
