import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, tenantApi } from '../../test/fixtures.js';
import { holdText, progressOf } from './utils/result.js';

/* La pantalla del resultado mira cómo está la reserva de verdad, no solo en qué quedó ese link. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // 25/11/2026, 10:00
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const held = (over) =>
  reservation({ id: 'r9', status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T13:15:00Z', ...over });
const confirmed = (over) => reservation({ id: 'r9', status: 'confirmada', paid: 40000, balance: 0, ...over });
const cancelled = (over) => reservation({ id: 'r9', status: 'cancelada', paid: 0, ...over });
const expired = (over) => held({ status: 'vencida', ...over });

/** Abre el resultado de ese cobro. Cambiando data, cambia lo que contesta la próxima vez. */
function open(checkout, reservations, { query = '', ...over } = {}) {
  const data = { checkout: { id: 'c1', kind: 'reserva', amount: 60000, ...checkout }, reservations };
  const fetch = mockApi(
    tenantApi({ 'GET /payments/checkouts/c1': () => [200, structuredClone(data)], ...over }),
  );
  renderApp(`/pago/resultado?checkout=c1${query}`);
  return { fetch, data };
}
const title = (name) => screen.findByRole('heading', { name });
const card = () => document.querySelector('.result-card').textContent;
const rejected = { status: 'abierto', lastPaymentStatus: 'rejected' };

describe('un pago que no se aprobó', () => {
  it('si ya la pagó con otro link (probó de nuevo y volvió atrás), dice que está confirmada', async () => {
    open(rejected, [confirmed()], { query: '&status=rejected' });
    expect(await title('Ese turno ya está pagado y confirmado')).toBeInTheDocument();
    expect(card()).toContain('No hace falta pagarlo de nuevo.');
    expect(screen.queryByRole('button', { name: 'Probar de nuevo' })).not.toBeInTheDocument();
  });

  it('también si son varios turnos juntos, y si canceló uno', async () => {
    open(rejected, [confirmed(), confirmed({ id: 'r10' }), cancelled({ id: 'r11' })]);
    expect(await title('Esos turnos ya están pagados y confirmados')).toBeInTheDocument();
  });

  it('se puede pagar mientras dure el plazo, aunque el turno ya haya empezado, y dice hasta cuándo', async () => {
    open(rejected, [held({ start: 480, upcoming: false })]); // empezó a las 8
    expect(await screen.findByRole('button', { name: 'Probar de nuevo' })).toBeInTheDocument();
    expect(card()).toContain('El turno sigue guardado hasta las 10:15');
  });

  it('si se venció, lo dice y no ofrece pagarla', async () => {
    open(rejected, [expired()]);
    expect(await title('El pago no se completó')).toBeInTheDocument();
    expect(card()).toContain('Se venció el tiempo para pagar y el turno se liberó.');
    expect(screen.queryByRole('button', { name: 'Probar de nuevo' })).not.toBeInTheDocument();
  });

  it('si la canceló ella, no dice que se liberó', async () => {
    open(rejected, [cancelled()]);
    expect(await title('Esa reserva está cancelada')).toBeInTheDocument();
    expect(card()).not.toMatch(/liberó/);
  });

  it('si se vence mientras mira la pantalla, al probar de nuevo cambia el texto y se va el botón', async () => {
    const user = userEvent.setup();
    const message = 'Se venció el tiempo para pagar y el turno se liberó. Reservalo de nuevo.';
    // Recién vencida: la reserva todavía figura esperando el pago.
    open(rejected, [held()], {
      'POST /bookings/r9/checkout': () => [409, { error: { code: 'HOLD_EXPIRED', message } }],
    });
    await user.click(await screen.findByRole('button', { name: 'Probar de nuevo' }));
    await waitFor(() => expect(card()).toContain('Si sigue libre, lo podés reservar de nuevo'));
    expect(screen.queryByRole('button', { name: 'Probar de nuevo' })).not.toBeInTheDocument();
    expect(screen.queryByText(message)).not.toBeInTheDocument(); // no se dice dos veces
  });

  it('si Mercado Pago no da el link, lo dice y deja el botón', async () => {
    const message = 'No pudimos abrir Mercado Pago. Tu turno está guardado hasta las 10:15: probá de nuevo.';
    open(rejected, [held()], {
      'POST /bookings/r9/checkout': () => [409, { error: { code: 'CONFLICT', message } }],
    });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Probar de nuevo' })).toBeEnabled();
  });

  it('un saldo o un equipo que ya se pagó con otro link tampoco se ofrece de nuevo', async () => {
    const first = open({ ...rejected, kind: 'saldo' }, [confirmed()]);
    expect(await title('Ese saldo ya está pagado')).toBeInTheDocument();
    expect(first.fetch).toHaveBeenCalled();
    const rental = { machine: 'm1', name: 'Sculp', start: 600, end: 720 };
    const machines = [{ machine: 'm1', name: 'Sculp', start: 600, end: 720, amount: 6000 }];
    const progress = (r) =>
      progressOf({ checkout: { ...rejected, kind: 'maquina', rental }, reservations: [r] }, null);
    expect(progress(confirmed({ machines })).over.title).toBe('Ese equipo ya está alquilado');
    expect(progress(confirmed()).payable).toHaveLength(1);
  });
});

describe('un pago que se devuelve', () => {
  it('si estaba repetido, primero dice que el turno está confirmado', async () => {
    open({ status: 'sin_turno' }, [confirmed()], { query: '&status=approved' });
    expect(await title('Ese turno ya está pagado y confirmado')).toBeInTheDocument();
    expect(card()).toContain('Este pago de $60.000 estaba repetido. Te lo devolvemos entero');
  });

  it.each([
    [[cancelled()], /pero esa reserva ya estaba cancelada\. Te lo devolvemos entero/],
    [[cancelled(), held({ id: 'r10' })], /pero uno de esos turnos ya estaba cancelado\. Te lo devolvemos/],
  ])('si la había cancelado, no dice que la tomó otra persona', async (reservations, text) => {
    open({ status: 'sin_turno' }, reservations);
    expect(await title('Te devolvemos este pago')).toBeInTheDocument();
    expect(card()).toMatch(text);
    expect(card()).not.toMatch(/otra persona/);
  });

  it('si llegó tarde, no asegura que la tomó otra persona', async () => {
    open({ status: 'sin_turno' }, [expired()]);
    expect(await title('El pago llegó tarde')).toBeInTheDocument();
    expect(card()).toMatch(/el turno ya no estaba disponible\. Te vamos a devolver el total/);
  });

  it('si era un saldo y el precio cambió, dice cuánto debe ahora', async () => {
    open({ kind: 'saldo', status: 'saldo_de_mas', amount: 50000 }, [
      confirmed({ paid: 50000, balance: 10000 }),
    ]);
    expect(await title('Te devolvemos este pago')).toBeInTheDocument();
    expect(card()).toMatch(/Ahora el saldo es de \$10\.000: lo podés pagar en Mis reservas/);
    expect(card()).not.toMatch(/ya estaba pagado/);
  });

  it('si era el saldo de un turno que le habían anotado por error, lo dice: ella no canceló nada', async () => {
    open({ kind: 'saldo', status: 'saldo_de_mas', amount: 20000 }, [cancelled({ late: true })]);
    expect(await title('Te devolvemos este pago')).toBeInTheDocument();
    expect(card()).toContain('ya no hacía falta: ese turno se había anotado por error.');
    expect(card()).not.toMatch(/cancelada/);
  });

  it('si el monto no coincide, también vuelve', async () => {
    open({ status: 'monto_incorrecto' }, [held()]);
    expect(await title('Hubo un problema con el pago')).toBeInTheDocument();
    expect(card()).toContain('Te lo devolvemos entero por Mercado Pago');
  });
});

describe('un saldo que se acreditó', () => {
  const paid = { kind: 'saldo', status: 'aprobado', amount: 30000 };

  it('si no debe nada más, dice que está todo abonado', async () => {
    open(paid, [confirmed()]);
    expect(await title('¡Saldo pagado!')).toBeInTheDocument();
    expect(card()).toContain('Ya está todo abonado.');
  });

  it('si el turno pasó a salir más mientras lo pagaba, dice cuánto le falta', async () => {
    open(paid, [confirmed({ total: 100000, paid: 60000, balance: 40000 })]);
    expect(await title('¡Recibimos tu pago!')).toBeInTheDocument();
    expect(card()).toContain('Todavía quedan $40.000 por pagar: el precio del turno cambió.');
    expect(card()).not.toMatch(/todo abonado|Saldo pagado/);
  });

  it('si esa reserva ya no está en el sistema, igual se ve', async () => {
    open(paid, []);
    expect(await title('¡Saldo pagado!')).toBeInTheDocument();
  });
});

describe('mientras se confirma', () => {
  it('cobrado pero sin pasar a la reserva no es «reservado»: espera y sigue preguntando', async () => {
    const { data } = open({ status: 'aprobado', takenAt: 'x' }, [held()], { query: '&status=approved' });
    expect(await title('Confirmando tu pago…')).toBeInTheDocument();
    data.checkout = { ...data.checkout, settledAt: 'x' };
    data.reservations = [confirmed()];
    expect(
      await screen.findByRole('heading', { name: '¡Turno reservado!' }, { timeout: 5000 }),
    ).toBeVisible();
  });

  it('un saldo cobrado que falta anotar, tampoco; los de antes, que no lo decían, sí', () => {
    const progress = (over) =>
      progressOf({
        checkout: { kind: 'saldo', status: 'aprobado', ...over },
        reservations: [confirmed({ balance: 10 })],
      });
    expect(progress({ takenAt: 'x' }).waiting).toBe(true);
    expect(progress({ takenAt: 'x', settledAt: 'x' }).waiting).toBe(false);
    expect(progress({}).waiting).toBe(false);
  });

  it('si una de las preguntas falla, no muestra un error: sigue esperando', async () => {
    let fail = false;
    const data = {
      checkout: { id: 'c1', kind: 'reserva', amount: 1, status: 'abierto' },
      reservations: [held()],
    };
    const fetch = mockApi(
      tenantApi({
        'GET /payments/checkouts/c1': () => (fail ? [500, { error: { message: 'Se rompió' } }] : [200, data]),
      }),
    );
    renderApp('/pago/resultado?checkout=c1');
    await title('Confirmando tu pago…');
    fail = true;
    const asked = () => fetch.mock.calls.filter(([url]) => url.includes('/payments/checkouts/c1')).length;
    await waitFor(() => expect(asked()).toBeGreaterThan(1), { timeout: 5000 });
    await act(async () => {});
    expect(screen.queryByText('Se rompió')).not.toBeInTheDocument();
    expect(await title('Confirmando tu pago…')).toBeInTheDocument();
  });

  it('si tarda, cuenta hasta cuándo está guardado y qué pasa después', () => {
    const now = NOW.getTime();
    expect(holdText([held()], now)).toBe(
      'El turno está guardado hasta las 10:15. Si el pago se acredita después y sigue libre, es tuyo igual; si no, te lo devolvemos entero.',
    );
    expect(holdText([held(), held()], now)).toMatch(
      /^Los turnos están guardados .* siguen libres, son tuyos igual/,
    );
    expect(holdText([expired()], now)).toMatch(
      /^El plazo para pagar ya se venció\. Si el pago se acredita y sigue/,
    );
    expect(holdText([confirmed()], now)).toBe('');
  });
});

it('si pagó y después la canceló, no dice que está reservada', async () => {
  open({ status: 'aprobado' }, [cancelled()]);
  expect(await title('Esa reserva se canceló')).toBeInTheDocument();
});

it('el resultado nombra los equipos que sumó', async () => {
  const machines = [
    { machine: 'm1', name: 'Sculp', pricePerHour: 3000 },
    { machine: 'm2', name: 'Láser', pricePerHour: 3000 },
  ];
  open({ status: 'aprobado' }, [confirmed({ machines })]);
  await title('¡Turno reservado!');
  expect(screen.getByText('Con Sculp y Láser')).toBeInTheDocument();
});

it('si son varios turnos juntos, los nombra una sola vez', async () => {
  const machines = [{ machine: 'm1', name: 'Sculp', pricePerHour: 3000 }];
  open({ status: 'aprobado' }, [confirmed({ machines }), confirmed({ id: 'r10', machines })]);
  await title('¡2 turnos reservados!');
  expect(screen.getByText('Todos con Sculp')).toBeInTheDocument();
  expect(screen.queryByText('Con Sculp')).not.toBeInTheDocument();
});
