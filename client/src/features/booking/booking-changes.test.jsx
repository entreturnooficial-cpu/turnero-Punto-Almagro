import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, machines, reservation, settings, tenantApi } from '../../test/fixtures.js';

/* Lo que puede cambiar mientras se elige un turno: que lo tome otra, que venza, los términos, los equipos, el cobro. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW); // miércoles 25/11/2026, 10:00
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const error = (code, message, details) => [409, { error: { code, message, details } }];
const made = (dates, over) =>
  dates.map((date, i) => ({
    id: `n${i}`,
    date,
    total: 40000,
    deposit: 12000,
    holdUntil: '2026-11-25T13:15:00Z',
    ...over,
  }));
const checkout = { id: 'c1', provider: 'simulado', url: 'http://localhost:5173/pago/simulado?checkout=c1' };
const posts = (fetch, path = '/bookings') =>
  fetch.mock.calls
    .filter(([url, o]) => o?.method === 'POST' && url.endsWith(path))
    .map(([, o]) => JSON.parse(o.body ?? '{}'));

/** Abre la ventana para el Box 1 de hoy de 8 a 12. over: la API. */
async function openBooking(over) {
  const fetch = mockApi(tenantApi(over));
  const app = renderApp('/agenda/b1?vista=dia');
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Reservar turno' }));
  const button = (name) => dialog.getByRole('button', { name });
  const click = async (name) => user.click(await dialog.findByRole('button', { name }));
  /** Elige pagar todo, acepta los términos y toca «Pagar». */
  const payAll = async () => {
    await click(/Todo ahora/);
    await user.click(dialog.getByRole('checkbox', { name: /Acepto los/ }));
    await click(/^Pagar/);
  };
  return { fetch, user, dialog, button, click, payAll, ...app };
}
const isOpen = () => Boolean(screen.queryByRole('dialog', { name: 'Reservar turno' }));

describe('si otra le ganó el turno', () => {
  const TAKEN = 'El horario del Miércoles 25 de noviembre ya no está disponible. Elegí otro.';

  it('ya no se puede pagar: ofrece elegir otro, y cierra la ventana', async () => {
    const t = await openBooking({
      'POST /bookings': () => error('SLOT_TAKEN', TAKEN, { date: '2026-11-25' }),
    });
    await t.payAll();
    expect(await t.dialog.findByRole('alert')).toHaveTextContent(TAKEN);
    expect(t.dialog.queryByRole('button', { name: /^Pagar/ })).not.toBeInTheDocument();
    await t.click('Elegir otro turno');
    expect(isOpen()).toBe(false);
  });

  it('si en realidad lo tiene ella (no le llegó la respuesta), la lleva a Mis reservas', async () => {
    const message =
      'El turno del Miércoles 25 de noviembre ya es tuyo: está en Mis reservas y falta pagarlo.';
    let mine = [];
    const t = await openBooking({
      'GET /bookings/mine': () => [200, { reservations: mine }],
      'POST /bookings': () => {
        mine = [
          reservation({
            box: { id: 'b1', name: 'Box 1' },
            status: 'pendiente_pago',
            holdUntil: '2026-11-25T13:15:00Z',
          }),
        ];
        return error('SLOT_TAKEN', message, { date: '2026-11-25' });
      },
    });
    await t.payAll();
    expect(await t.dialog.findByRole('heading', { name: 'Ese turno ya es tuyo' })).toBeInTheDocument();
    expect(t.dialog.getByRole('alert')).toHaveTextContent(message);
    expect(t.dialog.getByRole('link', { name: 'Ver mis reservas' })).toHaveAttribute('href', '/mis-reservas');
  });

  it('puede volver y fijar las otras semanas: el día perdido figura ocupado y no se cobra', async () => {
    let taken = false;
    const t = await openBooking({
      'GET /settings': () => [200, { settings: { ...settings, depositFrom: 4 } }],
      'GET /agenda': (_b, q) => [200, agendaFor(q, { busy: taken ? ['2026-11-25'] : [] })],
      'POST /bookings': (b) => {
        if (taken) return [201, { reservations: made(b.dates), checkout: null }];
        taken = true;
        return error('SLOT_TAKEN', TAKEN, { date: '2026-11-25' });
      },
    });
    await t.payAll();
    await t.click('Volver');
    expect(t.button(/Todo ahora/)).toBeDisabled();
    expect(t.button(/Todo ahora/)).toHaveTextContent('Ese turno ya no está libre');
    await t.click('4 semanas');
    expect(await t.dialog.findByText(/Se reservan 3 de 4/)).toBeInTheDocument();
    expect(t.dialog.getAllByText(/ocupado o cerrado/)).toHaveLength(1);
    // El servidor cuenta desde el primero que reserva: con tres no alcanza para la seña desde cuatro.
    expect(t.button(/Seña del 30%/)).toBeDisabled();
    await t.click(/Todo ahora/);
    await t.click('Pagar $120.000 con Mercado Pago');
    await waitFor(() => expect(posts(t.fetch)).toHaveLength(2));
    expect(posts(t.fetch)[1].dates).toEqual(['2026-12-02', '2026-12-09', '2026-12-16']);
  });

  it('en «Agregar días», el que había elegido deja de figurar elegido', async () => {
    const t = await openBooking({
      'POST /bookings': () => error('SLOT_TAKEN', TAKEN, { date: '2026-11-25' }),
    });
    await t.click(/Agregar días/);
    expect(
      await t.dialog.findByRole('button', { name: /25 de noviembre: el día que elegiste/ }),
    ).toBeVisible();
    await t.payAll();
    await t.click('Volver');
    expect(t.button('Miércoles 25 de noviembre: ocupado')).toBeDisabled();
  });
});

it('si se venció esperando el link, el mismo botón lo reserva de nuevo', async () => {
  let held = 0;
  const t = await openBooking({
    'POST /bookings': (b) => [
      201,
      { reservations: made(b.dates, { id: `v${++held}` }), checkout: held > 1 ? checkout : null },
    ],
    'POST /bookings/v1/checkout': () =>
      error('HOLD_EXPIRED', 'Se venció el tiempo para pagar. Reservalo de nuevo.'),
    'GET /payments/checkouts/c1': () => [
      200,
      { checkout: { ...checkout, kind: 'reserva', status: 'abierto', amount: 40000 }, reservations: [] },
    ],
  });
  await t.payAll();
  expect(await t.dialog.findByRole('alert')).toHaveTextContent(
    'Te guardamos el turno hasta las 10:15, pero no pudimos abrir Mercado Pago.',
  );
  await t.click(/^Pagar/);
  expect(await t.dialog.findByText(/Se venció el tiempo para pagar/)).toBeInTheDocument();
  await t.dialog.findByRole('button', { name: 'Volver' }); // ya no tiene nada guardado
  await t.click(/^Pagar/);
  expect(await screen.findByText('Pago de prueba · sin Mercado Pago')).toBeInTheDocument();
  expect(posts(t.fetch)).toHaveLength(2);
});

describe('si cambiaron las reglas', () => {
  it('los términos: hay que aceptarlos de nuevo', async () => {
    let terms = { terms: 'Las de antes.', termsVersion: 3 };
    const t = await openBooking({
      'GET /settings': () => [200, { settings: { ...settings, ...terms } }],
      'POST /bookings': (b) => {
        if (b.termsVersion === 4) return [201, { reservations: made(b.dates), checkout: null }];
        terms = { terms: 'Las nuevas.', termsVersion: 4 };
        return error('TERMS_CHANGED', 'Los términos cambiaron. Volvé a leerlos y aceptalos.');
      },
    });
    await t.payAll();
    expect(await t.dialog.findByRole('alert')).toHaveTextContent('Los términos cambiaron');
    expect(t.dialog.getByRole('checkbox', { name: /Acepto los/ })).not.toBeChecked();
    expect(t.button(/^Pagar/)).toBeDisabled();
    await t.click('términos y condiciones');
    expect(await screen.findByText('Las nuevas.')).toBeInTheDocument();
    await t.user.keyboard('{Escape}');
    await t.user.click(t.dialog.getByRole('checkbox', { name: /Acepto los/ }));
    await t.click(/^Pagar/);
    await waitFor(() => expect(posts(t.fetch).map((b) => b.termsVersion)).toEqual([3, 4]));
  });

  it('el aviso de datos: muestra el vigente y se acepta ese, no uno que no leyó', async () => {
    let notice = { version: 1, hash: 'h1', text: 'El aviso viejo.' };
    let accepted = false;
    const t = await openBooking({
      'GET /public/privacy': () => [200, notice],
      'POST /auth/privacy': (b) => {
        accepted = b.hash === notice.hash;
        return [200, {}];
      },
      'POST /bookings': (b) =>
        accepted
          ? [201, { reservations: made(b.dates), checkout: null }]
          : error('PRIVACY_REQUIRED', 'Falta.'),
    });
    await t.click(/Todo ahora/);
    notice = { version: 2, hash: 'h2', text: 'El aviso nuevo.' };
    await t.user.click(t.dialog.getByRole('checkbox', { name: /Acepto los/ }));
    await t.click(/^Pagar/);
    const dialog = within(await screen.findByRole('dialog', { name: 'Aviso de datos personales' }));
    expect(dialog.getByText('El aviso nuevo.')).toBeInTheDocument();
    expect(dialog.queryByText('El aviso viejo.')).not.toBeInTheDocument();
    await t.user.click(dialog.getByRole('button', { name: 'Acepto y reservo' }));
    await waitFor(() => expect(posts(t.fetch)).toHaveLength(2));
    expect(posts(t.fetch, '/auth/privacy')).toEqual([{ version: 2, hash: 'h2' }]);
  });
});

describe('los equipos', () => {
  const sculp = { ...machines[0], name: 'Sculp' };

  it('al confirmar dice cuál sumó y cuánto suma', async () => {
    const t = await openBooking({
      'GET /catalog/machines/availability': () => [200, { machines: [{ ...sculp, available: true }] }],
    });
    await t.user.click(await t.dialog.findByRole('checkbox', { name: /Sculp/ }));
    await t.click('4 semanas');
    await t.dialog.findByText('4 turnos');
    await t.click(/Todo ahora/);
    const recap = document.querySelector('.recap').textContent;
    expect(recap).toContain('EquipoSculp (+$48.000)'); // 4 horas × $3.000 × 4 turnos
  });

  it('si no cargan, lo dice; y si había sumado uno, no sigue sin él', async () => {
    let fail = true;
    const t = await openBooking({
      'GET /catalog/machines/availability': (_b, q) =>
        fail && q.get('date') !== '2026-11-25'
          ? [500, { error: { message: 'Se rompió' } }]
          : [200, { machines: [{ ...sculp, available: true }] }],
    });
    await t.user.click(await t.dialog.findByRole('checkbox', { name: /Sculp/ }));
    await t.click('4 semanas');
    expect(await t.dialog.findByRole('alert')).toHaveTextContent(
      'No pudimos ver si el equipo que sumaste está libre.',
    );
    expect(t.button(/Todo ahora/)).toBeDisabled();
    expect(t.button(/Seña del 30%/)).toBeDisabled();
    fail = false;
    await t.click('Reintentar');
    expect(await t.dialog.findByRole('checkbox', { name: /Sculp/ })).toBeChecked();
    expect(t.button(/Todo ahora/)).toBeEnabled();
    expect(t.dialog.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si no cargan y no había sumado ninguno, se puede reservar igual', async () => {
    const t = await openBooking({
      'GET /catalog/machines/availability': () => [500, { error: { message: 'Se rompió' } }],
    });
    expect(await t.dialog.findByRole('alert')).toHaveTextContent('No pudimos cargar los equipos.');
    expect(t.button(/Todo ahora/)).toBeEnabled();
  });
});

describe('si el consultorio no puede cobrar', () => {
  it('lo dice apenas se abre y no deja seguir; si lo conectan, se destraba', async () => {
    let canCharge = false;
    const t = await openBooking({
      'GET /settings': () => [200, { settings: { ...settings, canCharge } }],
      'GET /public/branding': () => [200, { covers: [], whatsapp: '5491123456789' }],
    });
    expect(t.dialog.getByRole('status')).toHaveTextContent(
      'Por ahora el consultorio no puede cobrar con Mercado Pago. Avisale a la administración para poder reservar.',
    );
    const link = await t.dialog.findByRole('link', { name: 'Escribirle por WhatsApp' });
    expect(new URL(link.href).searchParams.get('text')).toMatch(
      /^Hola, soy Laura Gómez\. Quiero reservar y /,
    );
    expect(t.button(/Todo ahora/)).toBeDisabled();
    expect(t.button(/Seña del 30%/)).toBeDisabled();
    canCharge = true;
    await act(() => t.qc.invalidateQueries({ queryKey: ['settings'] }));
    await waitFor(() => expect(t.button(/Todo ahora/)).toBeEnabled());
    expect(t.dialog.queryByText(/no puede cobrar/)).not.toBeInTheDocument();
  });

  it('a quien debe algo también se lo dice arriba', async () => {
    const t = await openBooking({
      'GET /settings': () => [200, { settings: { ...settings, maxBalances: 0 } }],
      'GET /bookings/mine': () => [200, { reservations: [reservation()] }],
    });
    expect(await t.dialog.findByRole('status')).toHaveTextContent(
      /^Primero terminá de pagar .* en Mis reservas\.$/,
    );
  });
});

it('con seña de varios turnos, dice el saldo de cada uno y el de todos', async () => {
  const t = await openBooking();
  expect(t.button(/Seña del 30%/)).toHaveTextContent('El resto ($28.000) antes del turno');
  await t.click('4 semanas');
  await t.dialog.findByText('4 turnos');
  const text = '$28.000 antes de cada turno ($112.000 en total)';
  expect(t.button(/Seña del 30%/)).toHaveTextContent(`El resto: ${text}`);
  await t.click(/Seña del 30%/);
  expect(t.dialog.getByText(text)).toBeInTheDocument();
});

it('no ofrece la seña por fijarlo si las cuatro semanas todavía no se pueden reservar', async () => {
  const perk = /Fijándolo 4 semanas/;
  const withWeeks = (bookingWeeksAhead) => ({
    'GET /settings': () => [200, { settings: { ...settings, depositFrom: 4, bookingWeeksAhead } }],
  });
  const first = await openBooking(withWeeks(2)); // hasta el domingo 13/12: entran tres miércoles
  expect(first.dialog.queryByText(perk)).not.toBeInTheDocument();
  first.unmount();
  const second = await openBooking(withWeeks(3));
  expect(second.dialog.getByText(perk)).toBeInTheDocument();
});

describe('«atrás» con la ventana abierta', () => {
  it('vuelve un paso, después la cierra, y recién después sale del consultorio', async () => {
    const t = await openBooking();
    const goBack = () => act(() => t.router.navigate(-1));
    await act(() => t.router.navigate('/agenda')); // de dónde venía
    await act(() => t.router.navigate('/agenda/b1?vista=dia'));
    await t.user.click(await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Reservar turno' }));
    await t.user.click(dialog.getByRole('button', { name: '4 semanas' }));
    await dialog.findByText('4 turnos');
    await t.user.click(dialog.getByRole('button', { name: /Todo ahora/ }));
    await t.user.click(dialog.getByRole('button', { name: 'términos y condiciones' }));

    await goBack(); // lo de más arriba
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Términos y condiciones' })).toBeNull());
    expect(dialog.getByText('Revisá y confirmá')).toBeInTheDocument();
    await goBack();
    expect(await dialog.findByText('¿Cuánto pagás ahora?')).toBeInTheDocument();
    expect(dialog.getByText('4 turnos')).toBeInTheDocument(); // no perdió lo elegido
    await goBack();
    await waitFor(() => expect(isOpen()).toBe(false));
    expect(t.router.state.location.pathname).toBe('/agenda/b1');
    await goBack();
    await waitFor(() => expect(t.router.state.location.pathname).toBe('/agenda'));
  });

  it('cerrarla con la X no deja un paso de más', async () => {
    const t = await openBooking();
    await act(() => t.router.navigate('/agenda'));
    await act(() => t.router.navigate('/agenda/b1?vista=dia'));
    await t.user.click(await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }));
    await t.user.click(screen.getByRole('button', { name: 'Cerrar' }));
    await act(() => t.router.navigate(-1));
    await waitFor(() => expect(t.router.state.location.pathname).toBe('/agenda'));
  });
});

it('al cambiar de paso, el foco pasa a su título', async () => {
  const t = await openBooking();
  await t.click(/Todo ahora/);
  expect(t.dialog.getByRole('heading', { name: 'Revisá y confirmá' })).toHaveFocus();
  await t.click('Volver');
  expect(t.dialog.getByRole('heading', { name: '¿Cuánto pagás ahora?' })).toHaveFocus();
});
