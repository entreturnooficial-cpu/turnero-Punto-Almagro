import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, reservation, settings, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026 a las 10:00
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const next = reservation({ id: 'r2', date: '2026-12-10' });
const failed = (status, message, code = 'CONFLICT') => [status, { error: { code, message } }];

/** Abre Mis reservas con esas reservas (list se puede cambiar después: es lo que contesta la API). */
function open({ list = [next], rules, ...over } = {}) {
  const state = { list };
  const fetch = mockApi(
    tenantApi({
      'GET /settings': () => [200, { settings: { ...settings, ...rules } }],
      'GET /bookings/mine': () => [200, { reservations: state.list }],
      ...over,
    }),
  );
  renderApp('/mis-reservas');
  const sent = (path) =>
    fetch.mock.calls
      .filter(([url, o]) => o.method === 'POST' && url.endsWith(path))
      .map(([, o]) => JSON.parse(o.body));
  return { user: userEvent.setup(), state, fetch, sent };
}
const click = async (user, name) => user.click(await screen.findByRole('button', { name }));
const dialog = (name) => within(screen.getByRole('dialog', { name }));

describe('qué se puede hacer según cuándo es el turno', () => {
  it('el que está en curso dice «Ahora»: se puede pagar el saldo, pero no cancelarlo ni cambiarlo', async () => {
    open({ list: [reservation({ id: 'hoy' })] }); // hoy de 8 a 12
    expect(await screen.findByText('Ahora')).toBeInTheDocument();
    expect(screen.getByText('Tenés 1 turno próximo.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pagar saldo $28.000' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancelar|Cambiar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Historial|ya pasaron/ })).not.toBeInTheDocument();
  });

  it('el que recién empezó y falta pagar se paga mientras dure el plazo', async () => {
    const hold = { status: 'pendiente_pago', payType: 'total', paid: 0, holdUntil: '2026-11-25T13:05:00Z' };
    open({ list: [reservation({ id: 'hoy', start: 570, ...hold })] });
    expect(await screen.findByRole('button', { name: 'Pagar' })).toBeInTheDocument();
    expect(screen.getByText(/Te guardamos el turno hasta las 10:05/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('si ya es tarde para cambiarlo de día no lo ofrece, y dice hasta cuándo se podía', async () => {
    open({ list: [reservation({ id: 'r1', date: '2026-11-26' })], rules: { rescheduleDaysBefore: 1 } });
    expect(
      await screen.findByText('Ya no se puede cambiar de día: se podía hasta 1 día antes.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cambiar de día' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('si se lo adelantó la administración, lo puede cambiar con la anticipación que tenía', async () => {
    const noticeFrom = { date: '2026-12-10', start: 480 };
    open({ list: [reservation({ id: 'r1', date: '2026-11-27', noticeFrom })] });
    expect(await screen.findByRole('button', { name: 'Cambiar de día' })).toBeInTheDocument();
    expect(screen.queryByText(/Ya no se puede cambiar/)).not.toBeInTheDocument();
  });

  it.each([
    [1, 0, 'Este turno se puede cambiar de día una sola vez.'],
    [3, 1, 'A este turno le quedan 2 cambios de día.'],
    [2, 1, 'Es el último cambio de día de este turno.'],
  ])('al cambiarlo dice cuántos cambios le quedan (%i permitidos, %i usados)', async (max, used, text) => {
    const { user } = open({ list: [{ ...next, rescheduleCount: used }], rules: { rescheduleMax: max } });
    await click(user, 'Cambiar de día');
    expect(dialog('Cambiar de día').getByText(text)).toBeInTheDocument();
  });
});

describe('sin el Mercado Pago conectado', () => {
  it('no le ofrece pagar el saldo por ahí: que lo arregle con la administración', async () => {
    open({ rules: { canCharge: false } });
    expect(
      await screen.findByText(/^El saldo \(\$28\.000\) arreglalo con la administración/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pagar saldo/ })).not.toBeInTheDocument();
  });
});

describe('un turno de hace casi un año que todavía debe', () => {
  it('dice de qué año es', async () => {
    open({ list: [reservation({ id: 'viejo', date: '2025-12-09', fulfilled: true })] });
    const card = (await screen.findByRole('button', { name: 'Pagar saldo $28.000' })).closest('article');
    expect(card).toHaveTextContent('Martes 9 de diciembre de 2025 · Box 2');
    expect(within(card).getByText('2025')).toBeInTheDocument();
  });

  it('uno de hace poco, no', async () => {
    open({ list: [reservation({ id: 'reciente', date: '2026-11-03', fulfilled: true })] });
    const card = (await screen.findByRole('button', { name: 'Pagar saldo $28.000' })).closest('article');
    expect(card).not.toHaveTextContent('2026');
  });
});

describe('pagar lo que quedó esperando el pago', () => {
  const hold = (id, date, over) =>
    reservation({
      id,
      date,
      groupId: 'g1',
      status: 'pendiente_pago',
      paid: 0,
      deposit: 12000,
      holdUntil: '2026-11-25T13:10:00Z',
      ...over,
    });

  it('dice cuántos turnos son y cuánto es cada uno, aunque los Ajustes no hayan cargado', async () => {
    const list = [hold('a1', '2026-12-01'), hold('a2', '2026-12-08'), hold('a3', '2026-12-15')];
    const { user } = open({
      list: [...list, hold('a4', '2026-12-22', { status: 'cancelada' })],
      'GET /settings': () => new Promise(() => {}),
    });
    await user.click((await screen.findAllByRole('button', { name: 'Pagar' }))[1]);
    const pay = dialog('Pagar reserva');
    expect(pay.getByText(/Seña de 3 turnos/).closest('p')).toHaveTextContent(
      'Seña de 3 turnos · 3 × $12.000',
    );
    expect(pay.getByText(/Martes 1 de diciembre · 08:00 a 12:00 y 2 turnos más/)).toBeInTheDocument();
    expect(pay.getByRole('button', { name: 'Pagar $36.000' })).toBeInTheDocument();
  });

  it('uno solo, como siempre; si pagó otra persona o venció, al cerrar se ve cómo quedó', async () => {
    const one = hold('a1', '2026-12-01', { groupId: undefined, payType: 'total' });
    const { user, state } = open({
      list: [one],
      'POST /bookings/a1/checkout': () => failed(409, 'Se venció el tiempo para pagar.'),
    });
    await click(user, 'Pagar');
    const pay = dialog('Pagar reserva');
    expect(pay.queryByText(/turnos/)).not.toBeInTheDocument();
    state.list = [{ ...one, status: 'vencida' }];
    await user.click(pay.getByRole('button', { name: 'Pagar $40.000' }));
    expect(await pay.findByRole('alert')).toHaveTextContent('Se venció el tiempo para pagar.');
    expect(await screen.findByText('Vencida')).toBeInTheDocument();
  });

  it('si desde otra pantalla cambió cuánto es, no va a Mercado Pago sin decirlo', async () => {
    const list = [hold('a1', '2026-12-01'), hold('a2', '2026-12-08'), hold('a3', '2026-12-15')];
    // En la compu canceló uno: los otros dos se pagan enteros.
    const checkout = { id: 'c1', provider: 'simulado', amount: 80000, url: '/pago/simulado?checkout=c1' };
    const ask = vi.fn(() => [200, { checkout }]);
    const { user } = open({ list, 'POST /bookings/a1/checkout': ask });
    await user.click((await screen.findAllByRole('button', { name: 'Pagar' }))[0]);
    const pay = dialog('Pagar reserva');
    await user.click(pay.getByRole('button', { name: 'Pagar $36.000' }));
    expect(await pay.findByRole('alert')).toHaveTextContent('El monto cambió: ahora son $80.000.');
    expect(pay.queryByText(/3 × /)).not.toBeInTheDocument();
    expect(ask).toHaveBeenCalledTimes(1);
    await user.click(pay.getByRole('button', { name: 'Pagar $80.000' })); // ahora sí
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe('con la cuenta suspendida', () => {
  it('no le ofrece lo que no puede: elegir otro día', async () => {
    const boxChange = { status: 'pendiente', from: { box: 'b1', date: '2026-12-10', start: 480, end: 720 } };
    const { laura } = await import('../../test/fixtures.js');
    open({
      list: [{ ...next, needsAnswer: true, boxChange }],
      'GET /auth/session': () => [200, { user: { ...laura, status: 'suspendido' } }],
    });
    expect(
      await screen.findByText(/Si no te sirve, podés cancelarlo y te devolvemos todo/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar cambio' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Elegir otro día' })).not.toBeInTheDocument();
  });
});

describe('si algo cambió mientras miraba', () => {
  const preview = (amount, rule = 'Cancelás con 7 días o más de anticipación.') => [200, { amount, rule }];
  const other = { ...next, id: 'r3', date: '2026-12-17' };

  it('cancelar: si ahora se devuelve otra cosa, muestra el monto nuevo y hay que confirmarlo', async () => {
    let now = 12000;
    const { user, sent } = open({
      'GET /bookings/r2/refund-preview': () => preview(now),
      'POST /bookings/r2/cancel': ({ refund }) => {
        now = 0; // pasó el plazo con la ventana abierta
        return refund === now
          ? [200, { reservation: next, refund: { amount: 0 } }]
          : failed(409, 'Lo que se devuelve cambió mientras mirabas.', 'REFUND_CHANGED');
      },
    });
    await click(user, 'Cancelar');
    const box = dialog('Cancelar reserva');
    expect(await box.findByText('$12.000')).toBeInTheDocument();
    await user.click(box.getByRole('button', { name: 'Sí, cancelar' }));
    expect(await box.findByText('$0')).toBeInTheDocument();
    expect(box.getByRole('alert')).toHaveTextContent('cambió mientras mirabas');
    await user.click(box.getByRole('button', { name: 'Sí, cancelar' }));
    expect(await screen.findByText('Reserva cancelada.')).toBeInTheDocument();
    expect(sent('/r2/cancel')).toEqual([{ refund: 12000 }, { refund: 0 }]);
  });

  it('cancelar una que ya no se puede: lo dice una sola vez, y atrás se ve cómo quedó', async () => {
    const { user, state } = open({
      'GET /bookings/r2/refund-preview': () => failed(400, 'Esta reserva ya no se puede cancelar.'),
    });
    expect(await screen.findByText('Confirmada')).toBeInTheDocument();
    state.list = [{ ...next, status: 'cancelada' }]; // la canceló la administración
    await click(user, 'Cancelar');
    expect(await screen.findByText('Cancelada')).toBeInTheDocument();
    const box = dialog('Cancelar reserva');
    expect(box.getAllByText('Esta reserva ya no se puede cancelar.')).toHaveLength(1);
    expect(box.getByRole('button', { name: 'Sí, cancelar' })).toBeDisabled();
  });

  it('si se canceló y se perdió la respuesta, la tarjeta lo muestra', async () => {
    const { user, state } = open({
      'GET /bookings/r2/refund-preview': () => preview(12000),
      'POST /bookings/r2/cancel': () => {
        state.list = [{ ...next, status: 'cancelada' }];
        throw new TypeError('Failed to fetch');
      },
    });
    await click(user, 'Cancelar');
    const ok = dialog('Cancelar reserva').getByRole('button', { name: 'Sí, cancelar' });
    await waitFor(() => expect(ok).toBeEnabled());
    await user.click(ok);
    expect(await screen.findByText(/No pudimos conectarnos/)).toBeInTheDocument();
    expect(await screen.findByText('Cancelada')).toBeInTheDocument();
  });

  it('mientras se cancela la ventana no se cierra, y después dice cuánto le devuelven', async () => {
    let finish;
    const { user } = open({
      'GET /bookings/r2/refund-preview': () => preview(12000),
      'POST /bookings/r2/cancel': () =>
        new Promise((done) => {
          finish = () => done([200, { reservation: next, refund: { amount: 12000 } }]);
        }),
    });
    await click(user, 'Cancelar');
    const box = dialog('Cancelar reserva');
    await waitFor(() => expect(box.getByRole('button', { name: 'Sí, cancelar' })).toBeEnabled());
    await user.click(box.getByRole('button', { name: 'Sí, cancelar' }));
    expect(box.getByRole('button', { name: 'Cerrar' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Cancelar reserva' })).toBeInTheDocument();
    finish();
    expect(await screen.findByText(/Te devolvemos \$12\.000: te mandamos/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cada ventana empieza sin el error de la anterior', async () => {
    const { user } = open({
      list: [next, other],
      'GET /bookings/r2/refund-preview': () => preview(12000),
      'GET /bookings/r3/refund-preview': () => preview(12000),
      'POST /bookings/r2/cancel': () => failed(500, 'Ocurrió un error inesperado.'),
      'POST /bookings/r2/balance': () => failed(500, 'Ocurrió un error inesperado.'),
    });
    for (const [button, title, ok, leave] of [
      ['Pagar saldo $28.000', 'Pagar saldo', 'Pagar $28.000', 'Volver'],
      ['Cancelar', 'Cancelar reserva', 'Sí, cancelar', 'No, mantener'],
    ]) {
      const [first, second] = await screen.findAllByRole('button', { name: button });
      await user.click(first);
      let box = dialog(title);
      await waitFor(() => expect(box.getByRole('button', { name: ok })).toBeEnabled());
      await user.click(box.getByRole('button', { name: ok }));
      expect(await box.findByRole('alert')).toBeInTheDocument();
      await user.click(box.getByRole('button', { name: leave }));
      await user.click(second);
      box = dialog(title);
      expect(box.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(box.getByRole('button', { name: leave }));
    }
  });

  it('cambiar de día: si otra persona tomó ese horario, lo saca de la lista y suelta lo elegido', async () => {
    let busy = [];
    const { user } = open({
      list: [{ ...next, box: { id: 'b1', name: 'Box 1' } }],
      'GET /agenda': (_b, q) => [200, agendaFor(q, { busy })],
      'POST /bookings/r2/reschedule': () => {
        busy = ['2026-12-11'];
        return failed(409, 'El horario del Viernes 11 de diciembre ya no está disponible. Elegí otro.');
      },
    });
    await click(user, 'Cambiar de día');
    const box = dialog('Cambiar de día');
    const friday = async () =>
      within((await box.findByText('Viernes 11 de diciembre')).closest('.move-day')).queryByRole('radio', {
        name: 'Box 1 · 08:00 a 12:00',
      });
    await user.click(await friday());
    await user.click(box.getByRole('button', { name: 'Cambiar' }));
    expect(await box.findByRole('alert')).toHaveTextContent('ya no está disponible');
    await waitFor(async () => expect(await friday()).toBeNull());
    expect(box.getByRole('button', { name: 'Cambiar' })).toBeDisabled();
    // Al elegir otro, el error ya no corre.
    await user.click(box.getAllByRole('radio')[0]);
    expect(box.queryByRole('alert')).not.toBeInTheDocument();
    expect(box.getByRole('button', { name: 'Cambiar' })).toBeEnabled();
  });

  it('si necesita otro consultorio, le puede escribir a la administradora con el turno ya puesto', async () => {
    const { user } = open({
      'GET /public/branding': () => [200, { covers: [], whatsapp: '5491123456789' }],
    });
    await click(user, 'Cambiar de día');
    const link = await dialog('Cambiar de día').findByRole('link', { name: 'Escribirle por WhatsApp' });
    expect(new URL(link.href).searchParams.get('text')).toBe(
      'Hola, soy Laura Gómez. Quiero pasar este turno a otro consultorio: Box 2 · Jueves 10 de diciembre · 08:00 a 12:00.',
    );
  });

  it('cambiar de día: mientras se guarda la ventana no se cierra', async () => {
    let finish;
    const { user } = open({
      'POST /bookings/r2/reschedule': () =>
        new Promise((done) => (finish = () => done(failed(409, 'Ese horario ya no está disponible.')))),
    });
    await click(user, 'Cambiar de día');
    const box = dialog('Cambiar de día');
    await user.click((await box.findAllByRole('radio'))[0]);
    await user.click(box.getByRole('button', { name: 'Cambiar' }));
    for (const name of ['Cerrar', 'Volver']) expect(box.getByRole('button', { name })).toBeDisabled();
    for (const option of box.getAllByRole('radio')) expect(option).toBeDisabled(); // elegir otro mandaba un segundo cambio
    await user.keyboard('{Escape}');
    finish();
    expect(await box.findByText('Ese horario ya no está disponible.')).toBeInTheDocument();
    expect(box.getByRole('button', { name: 'Volver' })).toBeEnabled();
  });

  it('cambiar de día sin conexión: queda lo elegido para probar de nuevo', async () => {
    const { user } = open({
      'POST /bookings/r2/reschedule': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await click(user, 'Cambiar de día');
    const box = dialog('Cambiar de día');
    await user.click((await box.findAllByRole('radio'))[0]);
    await user.click(box.getByRole('button', { name: 'Cambiar' }));
    expect(await box.findByRole('alert')).toHaveTextContent('No pudimos conectarnos');
    expect(box.getAllByRole('radio')[0]).toBeChecked();
    expect(box.getByRole('button', { name: 'Cambiar' })).toBeEnabled();
  });

  it('confirmar el cambio de consultorio sin conexión: lo dice sin esperar a que se traiga la lista', async () => {
    const from = { box: 'b1', date: '2026-12-10', start: 480, end: 720, total: 40000 };
    const boxChange = { status: 'pendiente', from, at: '2026-11-25T12:00:00.000Z' };
    const asked = { ...next, needsAnswer: true, boxChange };
    let times = 0;
    const { user } = open({
      'GET /bookings/mine': () => (times++ ? new Promise(() => {}) : [200, { reservations: [asked] }]),
      'POST /bookings/r2/box-change/confirm': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await click(user, 'Confirmar cambio');
    expect(await screen.findByText(/No pudimos conectarnos/)).toBeInTheDocument();
  });

  it('quitar un equipo cuando ya pasó el plazo: deja de prometer la devolución y dice por qué', async () => {
    const late = 'Faltan menos de 7 días para el turno: el equipo ya no se puede quitar.';
    let allowed = true;
    const rented = { machine: 'm1', name: 'Sculp', pricePerHour: 3000, start: 600, end: 720, amount: 6000 };
    const { user } = open({
      list: [{ ...next, machines: [rented] }],
      'GET /bookings/r2/machines/m1/refund-preview': () => [
        200,
        allowed ? { allowed, amount: 6000, rule: 'Se devuelve todo.' } : { allowed, amount: 0, rule: late },
      ],
      'POST /bookings/r2/machines/m1/remove': () => {
        allowed = false;
        return failed(400, late);
      },
    });
    await click(user, /^Quitar Sculp/);
    const box = dialog('Quitar el equipo');
    expect(await box.findByText('$6.000')).toBeInTheDocument();
    await user.click(box.getByRole('button', { name: 'Sí, quitarlo' }));
    await waitFor(() => expect(box.queryByText('$6.000')).not.toBeInTheDocument());
    expect(box.getAllByText(late)).toHaveLength(1);
    expect(box.getByRole('button', { name: 'Sí, quitarlo' })).toBeDisabled();
  });
});
