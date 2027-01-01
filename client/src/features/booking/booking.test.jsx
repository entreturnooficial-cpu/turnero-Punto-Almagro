import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, agendaFor, machines, reservation, tenantApi } from '../../test/fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const held = (over) =>
  reservation({
    id: 'r9',
    box: { id: 'b1', name: 'Box 1' },
    status: 'pendiente_pago',
    paid: 0,
    balance: 40000,
    holdUntil: '2026-11-25T13:15:00Z',
    ...over,
  });

async function openBooking(user) {
  // La agenda puede tardar en cargar con la máquina ocupada (corre en paralelo con otros tests).
  await user.click(
    await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
  );
  return screen.getByRole('dialog', { name: 'Reservar turno' });
}

describe('reservar en dos pasos (solo Mercado Pago)', () => {
  it('por Mercado Pago (simulado): reserva, paga y ve el turno confirmado', async () => {
    let checkoutStatus = 'abierto';
    const fetch = mockApi(
      tenantApi({
        'POST /bookings': () => [
          201,
          {
            reservations: [held({ method: 'mp' })],
            amountDue: 12000,
            checkout: {
              id: 'c1',
              url: 'http://localhost:5173/pago/simulado?checkout=c1',
              provider: 'simulado',
              amount: 12000,
            },
          },
        ],
        'GET /payments/checkouts/c1': () => [
          200,
          {
            checkout: { id: 'c1', kind: 'reserva', amount: 12000, status: checkoutStatus },
            reservations: [held({ status: checkoutStatus === 'aprobado' ? 'confirmada' : 'pendiente_pago' })],
          },
        ],
        'POST /payments/simulated/c1': (body) => {
          checkoutStatus = body.approve ? 'aprobado' : 'abierto';
          return [200, {}];
        },
      }),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);

    expect(within(dialog).getByText('Miércoles 25 de noviembre')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Seña del 30%/ }));
    // No hay paso de "cómo pagás": se paga siempre por Mercado Pago.
    expect(within(dialog).getByText('Revisá y confirmá')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Transferencia/ })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Mercado Pago (tarjeta o dinero en cuenta)')).toBeInTheDocument();

    const pay = within(dialog).getByRole('button', { name: 'Pagar $12.000 con Mercado Pago' });
    expect(pay).toBeDisabled(); // sin aceptar los términos
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(pay);

    expect(await screen.findByText('Pago de prueba · sin Mercado Pago')).toBeInTheDocument();
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body).toEqual({
      boxId: 'b1',
      dates: ['2026-11-25'],
      start: 480,
      end: 720,
      payType: 'sena',
      method: 'mp',
      acceptTerms: true,
      termsVersion: 3,
      total: 40000,
      deposit: 12000,
    });

    await user.click(screen.getByRole('button', { name: 'Aprobar el pago' }));
    expect(await screen.findByRole('heading', { name: '¡Turno reservado!' })).toBeInTheDocument();
  });

  it('fija el turno varias semanas y saltea las ocupadas', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [200, agendaFor(q, { busy: ['2026-12-09'] })],
        'POST /bookings': () => [
          409,
          {
            error: {
              code: 'CONFLICT',
              message: 'El horario del Miércoles 2 de diciembre ya no está disponible. Elegí otro.',
            },
          },
        ],
      }),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    expect(
      await within(dialog).findByText('Las fechas ocupadas o cerradas se saltean. Se reservan 3 de 4.'),
    ).toBeInTheDocument();
    // No son tres seguidas: dice cuáles.
    expect(within(dialog).getByText('Mié 25/11, mié 2/12 y mié 16/12')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Pagar $120.000 con Mercado Pago' }));

    // El servidor dice que una fecha se ocupó: se muestra el aviso y se puede volver a elegir.
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('ya no está disponible');
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body.dates).toEqual(['2026-11-25', '2026-12-02', '2026-12-16']);
  });

  it('«Agregar días»: suma otros días con el mismo consultorio y horario y los paga juntos', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [200, agendaFor(q, { busy: ['2026-11-27'] })],
        'POST /bookings': () => [
          409,
          {
            error: {
              code: 'CONFLICT',
              message: 'El horario del Martes 1 de diciembre ya no está disponible. Elegí otro.',
            },
          },
        ],
      }),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(within(dialog).getByRole('button', { name: /Agregar días/ }));
    const days = within(dialog).getByRole('group', { name: 'Días de la semana' });

    // El día elegido ya va; el viernes está ocupado, el domingo cerrado y el lunes ya pasó.
    expect(
      within(days).getByRole('button', { name: 'Miércoles 25 de noviembre: el día que elegiste' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      await within(days).findByRole('button', { name: 'Viernes 27 de noviembre: ocupado' }),
    ).toBeDisabled();
    expect(
      within(days).getByRole('button', { name: 'Domingo 29 de noviembre: no se puede reservar' }),
    ).toBeDisabled();
    expect(
      within(days).getByRole('button', { name: 'Lunes 23 de noviembre: no se puede reservar' }),
    ).toBeDisabled();

    await user.click(within(days).getByRole('button', { name: /Jueves 26 de noviembre: libre/ }));
    expect(within(dialog).getByText('Mié 25/11 y jue 26/11')).toBeInTheDocument();
    expect(within(dialog).getByText('2 días', { exact: false })).toBeInTheDocument();

    // La semana siguiente: suma el martes 1/12.
    await user.click(within(dialog).getByRole('button', { name: 'Semana siguiente' }));
    expect(within(dialog).getByText('30 de noviembre al 6 de diciembre')).toBeInTheDocument();
    await user.click(await within(days).findByRole('button', { name: /Martes 1 de diciembre: libre/ }));
    expect(within(dialog).getByText('Mié 25/11, jue 26/11 y mar 1/12')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    expect(within(dialog).getByText('Mié 25/11, Jue 26/11, Mar 1/12')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Pagar $120.000 con Mercado Pago' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('ya no está disponible');
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body.dates).toEqual(['2026-11-25', '2026-11-26', '2026-12-01']);
  });

  it('con «4 semanas», los días sumados también se repiten esas semanas', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /agenda': (_b, q) => [200, agendaFor(q, { busy: ['2026-12-10'] })],
        'POST /bookings': () => [409, { error: { code: 'CONFLICT', message: 'Probando.' } }],
      }),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    await user.click(within(dialog).getByRole('button', { name: /Agregar días/ }));
    const days = within(dialog).getByRole('group', { name: 'Días de la semana' });
    expect(within(dialog).getByText(/cada uno se repite las 4 semanas/)).toBeInTheDocument();
    await user.click(await within(days).findByRole('button', { name: /Jueves 26 de noviembre: libre/ }));

    // Miércoles y jueves durante 4 semanas: el jueves 10/12 está ocupado y se saltea.
    const grid = await within(dialog).findByRole('table', { name: 'Turnos por semana' });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Mié', 'Jue']);
    expect(within(grid).getAllByRole('row')).toHaveLength(5); // los días y las 4 semanas
    expect(
      within(grid).getByText('Jueves 10 de diciembre: ocupado o cerrado, se saltea'),
    ).toBeInTheDocument();
    expect(within(grid).getByText('Miércoles 16 de diciembre: se reserva')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Las fechas ocupadas o cerradas se saltean. Se reservan 7 de 8.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Cada mié y jue desde el 25/11')).toBeInTheDocument();
    expect(within(dialog).getByText('7 turnos')).toBeInTheDocument();

    // La semana siguiente ya viene marcada por la repetición.
    await user.click(within(dialog).getByRole('button', { name: 'Semana siguiente' }));
    expect(
      await within(days).findByRole('button', {
        name: 'Jueves 3 de diciembre: ya está en las semanas que elegiste',
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Acepto los/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Pagar $280.000 con Mercado Pago' }));
    await within(dialog).findByRole('alert');
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body.dates).toEqual([
      '2026-11-25',
      '2026-11-26',
      '2026-12-02',
      '2026-12-03',
      '2026-12-09',
      '2026-12-16',
      '2026-12-17',
    ]);
  });

  it('una máquina ocupada en un día sumado no se cobra y dice qué día', async () => {
    const fetch = mockApi(
      tenantApi({
        'GET /catalog/machines/availability': (_b, q) => [
          200,
          { machines: machines.map((m) => ({ ...m, available: q.get('date') !== '2026-11-26' })) },
        ],
        'POST /bookings': () => [409, { error: { code: 'CONFLICT', message: 'Probando.' } }],
      }),
    );
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    const machine = await within(dialog).findByRole('checkbox', { name: /Radiofrecuencia/ });
    await user.click(machine);
    // 4 horas de box ($40.000) + 4 horas de máquina ($12.000).
    expect(within(dialog).getByRole('button', { name: /Todo ahora/ })).toHaveTextContent('$52.000');

    await user.click(within(dialog).getByRole('button', { name: /Agregar días/ }));
    await user.click(await within(dialog).findByRole('button', { name: /Jueves 26 de noviembre: libre/ }));
    expect(await within(dialog).findByText('Ocupado el jue 26/11 en ese horario')).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /Radiofrecuencia/ })).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: /Todo ahora/ })).toHaveTextContent('$80.000');

    // Sacando el jueves vuelve a estar marcada.
    await user.click(within(dialog).getByRole('button', { name: /Jueves 26 de noviembre: sumado/ }));
    expect(await within(dialog).findByRole('checkbox', { name: /Radiofrecuencia/ })).toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: /Jueves 26 de noviembre: libre/ }));
    await within(dialog).findByText('Ocupado el jue 26/11 en ese horario');
    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Acepto los/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Pagar $80.000 con Mercado Pago' }));
    await within(dialog).findByRole('alert');
    const body = JSON.parse(
      fetch.mock.calls.find(([url, o]) => url.endsWith('/bookings') && o.method === 'POST')[1].body,
    );
    expect(body.dates).toEqual(['2026-11-25', '2026-11-26']);
    expect(body.machineIds).toBeUndefined();
  });

  it('dice cuánto suma la máquina en todos los turnos y que también se alquila por hora', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = within(await openBooking(user));
    const machine = await dialog.findByRole('checkbox', { name: /Radiofrecuencia/ });
    expect(dialog.getByText(/Van por todo el turno \(4 horas\)\./)).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'Equipos' })).toHaveAttribute('href', '/equipos');
    await user.click(machine);
    expect(dialog.getByText('Suma $12.000.')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: '4 semanas' }));
    expect(await dialog.findByText('Suma $48.000.')).toBeInTheDocument();
    expect(dialog.getByText(/\(4 horas, en los 4 turnos\)/)).toBeInTheDocument();
  });

  it('pide las máquinas una vez por día y, si la reserva choca, las vuelve a pedir', async () => {
    let taken = false;
    const fetch = mockApi(
      tenantApi({
        'GET /catalog/machines/availability': () => [
          200,
          { machines: machines.map((m) => ({ ...m, available: !taken })) },
        ],
        'POST /bookings': () => {
          taken = true; // otra profesional reservó la máquina mientras tanto
          return [
            409,
            { error: { code: 'CONFLICT', message: 'El equipo ya está reservado en ese horario.' } },
          ];
        },
      }),
    );
    const asked = () =>
      fetch.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.includes('/catalog/machines/availability'))
        .map((url) => new URL(url, 'http://localhost').searchParams.get('date'));
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(await within(dialog).findByRole('checkbox', { name: /Radiofrecuencia/ }));
    await user.click(within(dialog).getByRole('button', { name: '4 semanas' }));
    await user.click(within(dialog).getByRole('button', { name: /Agregar días/ }));
    const days = within(dialog).getByRole('group', { name: 'Días de la semana' });
    await user.click(await within(days).findByRole('button', { name: /Jueves 26 de noviembre: libre/ }));
    await within(dialog).findByText('8 turnos');

    // Miércoles y jueves durante 4 semanas: cada día se pidió una sola vez.
    await waitFor(() => expect(asked()).toHaveLength(8));
    expect(new Set(asked()).size).toBe(8);

    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Acepto los/ }));
    await user.click(within(dialog).getByRole('button', { name: /^Pagar .* con Mercado Pago$/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('El equipo ya está reservado');

    // Después del choque se vuelven a pedir los 8 días y la máquina aparece ocupada.
    await waitFor(() => expect(asked()).toHaveLength(16));
    await user.click(within(dialog).getByRole('button', { name: 'Volver' }));
    expect(
      await within(dialog).findByText('Ocupado el mié 25/11 y otros días en ese horario'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /Radiofrecuencia/ })).not.toBeChecked();
  });

  it('muestra los términos encima de la reserva sin cerrarla', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    const dialog = await openBooking(user);
    await user.click(within(dialog).getByRole('button', { name: /Todo ahora/ }));
    await user.click(within(dialog).getByRole('button', { name: /Mercado Pago/ }));
    await user.click(within(dialog).getByRole('button', { name: 'términos y condiciones' }));
    const terms = screen.getByRole('dialog', { name: 'Términos y condiciones' });
    expect(within(terms).getByText('Respetá el horario reservado.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Términos y condiciones' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Reservar turno' })).toBeInTheDocument();
  });
});
