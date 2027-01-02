import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, reservation, tenantApi } from '../../test/fixtures.js';
import { adminApi, detail, stats } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const manana = (over) => detail({ date: '2026-11-26', ...over });

/** La agenda se carga aparte la primera vez: con la máquina exigida puede tardar más de un segundo. */
const openReservation = async (user) =>
  user.click(await screen.findByRole('button', { name: /reserva de Laura Gómez/ }, { timeout: 4000 }));

/** Abre "Cambiar de día" de la reserva r5 y elige el primer horario libre del Box 2. */
async function pickBox2({ reservation = manana(), prices = { b1: 40000, b2: 60000 }, ...over } = {}) {
  const fetch = mockApi(
    adminApi({
      'GET /bookings/r5': () => [200, { reservation }],
      'GET /bookings/r5/box-prices': () => [200, { prices }],
      'POST /bookings/r5/reschedule': (body) => [
        200,
        { reservation: { ...reservation, needsAnswer: !body.requested } },
      ],
      ...over,
    }),
  );
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  await openReservation(user);
  await user.click(await screen.findByRole('button', { name: 'Cambiar de día' }));
  const dialog = screen.getByRole('dialog', { name: 'Cambiar de día' });
  await user.click((await within(dialog).findAllByRole('radio', { name: 'Box 2 · 08:00 a 12:00' }))[0]);
  const sent = () => {
    const call = fetch.mock.calls.find(([url]) => url.endsWith('/bookings/r5/reschedule'));
    return call && JSON.parse(call[1].body);
  };
  const answer = async (name) => user.click(await within(dialog).findByRole('radio', { name }));
  return { user, dialog, sent, answer, change: within(dialog).getByRole('button', { name: 'Cambiar' }) };
}

describe('la administradora pasa un turno a otro consultorio', () => {
  it('a un consultorio más caro por un problema: no se le cobra de más', async () => {
    const { user, dialog, sent, answer, change } = await pickBox2();
    await answer('Hubo un problema');
    expect(within(dialog).getByText(/Sigue en \$40\.000: no se le cobra de más\./)).toBeInTheDocument();
    // El de antes queda libre: si está roto, lo tiene que bloquear ella.
    expect(
      within(dialog).getByText(
        /Box 1 queda libre a esa hora: si no se puede usar, bloquealo con «Lo uso yo»\.$/,
      ),
    ).toBeInTheDocument();
    await user.click(change);
    expect(
      await screen.findByText(/Le mandamos un mail a Laura para que diga si le sirve/),
    ).toBeInTheDocument();
    expect(sent()).not.toHaveProperty('newTotal');
    expect(sent().requested).toBe(false);
  });

  it('a un consultorio más caro porque lo pidió: pasa al precio nuevo y ve cuánto queda por pagar', async () => {
    const { user, dialog, sent, answer, change } = await pickBox2();
    await answer('Lo pidió Laura');
    expect(within(dialog).getByText('Pasa a $60.000. Le quedan $40.000 por pagar.')).toBeInTheDocument();
    await user.click(change);
    expect(await screen.findByText(/el turno cambió/)).toBeInTheDocument();
    expect(sent()).toMatchObject({ boxId: 'b2', newTotal: 60000, requested: true });
  });

  it('a un consultorio más barato: baja de precio y avisa cuánto se le devuelve', async () => {
    const { user, dialog, sent, answer, change } = await pickBox2({
      reservation: manana({ paid: 40000, balance: 0 }),
      prices: { b1: 40000, b2: 30000 },
    });
    expect(await within(dialog).findByText(/Se le devuelven/)).toHaveTextContent(
      'Box 2 sale menos: el turno pasa de $40.000 a $30.000. Se le devuelven $10.000.',
    );
    await answer('Hubo un problema');
    expect(
      within(dialog).getByText(/Le llega un mail a Laura para que confirme el cambio/),
    ).toBeInTheDocument();
    await user.click(change);
    expect(await screen.findByText(/el turno cambió/)).toBeInTheDocument();
    expect(sent()).toMatchObject({ boxId: 'b2', newTotal: 30000, requested: false });
  });

  it('a un consultorio más barato con solo la seña: no hay devolución, debe menos', async () => {
    const { dialog } = await pickBox2({
      reservation: manana({ paid: 20000, balance: 20000 }),
      prices: { b1: 40000, b2: 30000 },
    });
    expect(await within(dialog).findByText(/Le quedan \$10\.000 por pagar/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Se le devuelven/)).not.toBeInTheDocument();
  });

  it('si sale lo mismo no habla de precios; si lo pidió ella, solo le avisa', async () => {
    const { user, dialog, sent, answer, change } = await pickBox2({ prices: { b1: 40000, b2: 40000 } });
    await answer('Lo pidió Laura');
    expect(within(dialog).queryByText(/este turno sale/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Le llega un mail a Laura con el detalle.')).toBeInTheDocument();
    await user.click(change);
    expect(await screen.findByText(/Le mandamos el detalle por mail/)).toBeInTheDocument();
    expect(sent()).toMatchObject({ requested: true });
    expect(sent()).not.toHaveProperty('newTotal');
  });

  it('un turno de más adelante se puede pasar a otro consultorio en su misma fecha', async () => {
    const { user, dialog, sent, answer, change } = await pickBox2({
      reservation: manana({ date: '2027-01-20' }),
      prices: { b1: 40000, b2: 40000 },
    });
    const day = within(dialog)
      .getByText(/20 de enero · mismo día/)
      .closest('.move-day');
    await user.click(within(day).getByRole('radio', { name: 'Box 2 · 08:00 a 12:00' }));
    await answer('Hubo un problema');
    await user.click(change);
    expect(await screen.findByText(/el turno cambió/)).toBeInTheDocument();
    expect(sent()).toMatchObject({ boxId: 'b2', date: '2027-01-20', start: 480, end: 720 });
  });

  it('la ficha dice en qué box estaba antes y si cambió el precio', async () => {
    const slot = { date: '2026-11-26', start: 480, end: 720 };
    mockApi(
      adminApi({
        'GET /bookings/r5': () => [
          200,
          {
            reservation: manana({
              reschedules: [
                {
                  from: { box: 'b2', ...slot },
                  to: { box: 'b1', ...slot },
                  price: { from: 40000, to: 60000 },
                  by: 'admin',
                  at: '2026-11-25T13:00:00Z',
                },
              ],
            }),
          },
        ],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await openReservation(user);
    expect(
      await screen.findByText(/antes en Box 2, el .* El precio pasó de \$40\.000 a \$60\.000\./),
    ).toBeInTheDocument();
  });

  it('ve en la agenda, el Resumen y la ficha que falta la respuesta', async () => {
    const boxChange = { status: 'pendiente', from: { box: 'b2' }, at: '2026-11-25T13:00:00Z' };
    const waiting = manana({ needsAnswer: true, boxChange });
    mockApi(
      adminApi({
        'GET /stats': () => [200, stats({ boxChanges: [waiting], next: [] })],
        'GET /bookings/r5': () => [200, { reservation: waiting }],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: /1 cambio de consultorio sin confirmar/ }));
    const panel = (
      await screen.findByRole('heading', { name: 'Cambios de consultorio sin confirmar' })
    ).closest('article');
    await user.click(within(panel).getByRole('button'));
    expect(await screen.findByText(/Todavía no respondió/)).toBeInTheDocument();
  });
});

describe('la profesional responde el cambio de consultorio', () => {
  const moved = reservation({
    id: 'r2',
    date: '2026-12-10',
    box: { id: 'b1', name: 'Box 1' },
    total: 30000,
    paid: 30000,
    balance: 0,
    needsAnswer: true,
    boxChange: {
      status: 'pendiente',
      from: { box: 'b2', date: '2026-12-10', start: 480, end: 720, total: 40000 },
      at: '2026-11-25T12:00:00.000Z',
    },
  });
  const open = (over = {}) => {
    const fetch = mockApi(
      tenantApi({ 'GET /bookings/mine': () => [200, { reservations: [moved] }], ...over }),
    );
    renderApp('/mis-reservas');
    const sent = (path) => {
      const call = fetch.mock.calls.find(([url]) => url.endsWith(path));
      return call && JSON.parse(call[1].body);
    };
    return { user: userEvent.setup(), sent };
  };

  it('ve qué turno tenía y lo confirma, aunque no le queden cambios de día', async () => {
    let list = [{ ...moved, rescheduleCount: 9 }];
    const { user, sent } = open({
      'GET /bookings/mine': () => [200, { reservations: list }],
      'POST /bookings/r2/box-change/confirm': () => {
        list = [{ ...moved, needsAnswer: false }];
        return [200, { reservation: list[0] }];
      },
    });
    expect(await screen.findByRole('heading', { name: /Te cambiamos de consultorio/ })).toBeInTheDocument();
    expect(await screen.findByText(/Box 2 · .*10 de diciembre/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Elegir otro día' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar turno' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar cambio' }));
    expect(await screen.findByText(/confirmaste el cambio/)).toBeInTheDocument();
    expect(sent('/box-change/confirm')).toEqual({ at: moved.boxChange.at });
    await vi.waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Confirmar cambio' })).not.toBeInTheDocument(),
    );
  });

  it('si se lo volvieron a cambiar, se lo dice', async () => {
    const { user } = open({
      'POST /bookings/r2/box-change/confirm': () => [
        409,
        { error: { message: 'El turno volvió a cambiar. Revisalo antes de confirmar.' } },
      ],
    });
    await user.click(await screen.findByRole('button', { name: 'Confirmar cambio' }));
    expect(await screen.findByText(/volvió a cambiar/)).toBeInTheDocument();
  });

  it('elige otro día en su consultorio o en el nuevo, menos en el suyo el día del problema', async () => {
    const { user, sent } = open({ 'POST /bookings/r2/reschedule': () => [200, { reservation: moved }] });
    await user.click(await screen.findByRole('button', { name: 'Elegir otro día' }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar de día' });
    const radios = await within(dialog).findAllByRole('radio', { name: /Box 2/ });
    const sameDay = within(dialog)
      .getByText(/mismo día/)
      .closest('.move-day');
    expect(within(sameDay).queryByRole('radio', { name: /Box 2/ })).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('radio', { name: /Box 1/ }).length).toBeGreaterThan(0);
    await user.click(radios[0]);
    expect(within(dialog).getByText(/vuelve a salir/)).toHaveTextContent('$40.000');
    await user.click(within(dialog).getByRole('button', { name: 'Cambiar' }));
    expect(await screen.findByText(/Te mandamos el detalle/)).toBeInTheDocument();
    expect(sent('/r2/reschedule')).toMatchObject({ boxId: 'b2' });
    expect(sent('/r2/reschedule')).not.toHaveProperty('requested');
  });
});
