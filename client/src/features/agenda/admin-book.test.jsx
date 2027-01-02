import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, settings } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const people = (...names) => names.map((name, i) => ({ id: `p${i}`, name, status: 'aprobado' }));

/** Abre «Reservar para un profesional» en un turno libre, con esa gente aprobada. */
async function openWith(users, { result, rules } = {}) {
  const sent = [];
  mockApi(
    adminApi({
      'GET /users': () => [200, { users }],
      'GET /settings': () => [200, { settings: { ...settings, ...rules } }],
      'POST /bookings/admin': (body) => {
        sent.push(body);
        return [201, { reservation: { id: 'r9' }, ...result }];
      },
    }),
  );
  renderApp('/admin/agenda/todos');
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
  await user.click(screen.getByRole('button', { name: /Reservar para un profesional/ }));
  const dialog = within(screen.getByRole('dialog', { name: 'Reservar para un profesional' }));
  const who = await dialog.findByRole('combobox', { name: 'Profesional' });
  const names = () =>
    within(who)
      .getAllByRole('option')
      .map((o) => o.textContent);
  return { user, dialog, who, names, sent, book: dialog.getByRole('button', { name: 'Reservar' }) };
}

describe('reservar para un profesional', () => {
  it('arranca sin nadie elegido y sin decir cuánto cobró: un toque apurado no reserva', async () => {
    const { user, dialog, who, book, sent } = await openWith(people('Laura Gómez', 'Martín Ruiz'));
    expect(who).toHaveDisplayValue('Elegí a quién');
    for (const option of dialog.getAllByRole('radio')) expect(option).not.toBeChecked();
    expect(book).toBeDisabled();

    await user.selectOptions(who, 'Martín Ruiz');
    expect(book).toBeDisabled();
    await user.click(dialog.getByRole('radio', { name: 'Todavía nada' }));
    await user.click(book);
    expect(
      await screen.findByText('Reserva cargada para Martín Ruiz. Se le avisó por mail.'),
    ).toBeInTheDocument();
    expect(sent).toEqual([expect.objectContaining({ tenantId: 'p1', charge: 'nada' })]);
  });

  it('si no carga la lista lo dice y deja reintentar: no es que no haya nadie', async () => {
    let down = true;
    mockApi(
      adminApi({
        'GET /users': () =>
          down
            ? [500, { error: { message: 'Ocurrió un error inesperado. Probá de nuevo.' } }]
            : [200, { users: people('Laura Gómez') }],
      }),
    );
    renderApp('/admin/agenda/todos');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Box 1 de 16:00 a 20:00: libre' }));
    await user.click(screen.getByRole('button', { name: /Reservar para un profesional/ }));
    const dialog = within(screen.getByRole('dialog', { name: 'Reservar para un profesional' }));
    const retry = await dialog.findByRole('button', { name: 'Reintentar' });
    expect(dialog.queryByText(/Todavía no hay profesionales/)).not.toBeInTheDocument();
    down = false;
    await user.click(retry);
    expect(await dialog.findByRole('option', { name: /^Laura Gómez/ })).toBeInTheDocument();
  });

  it('si el mail no salió, lo dice', async () => {
    const t = await openWith(people('Martín Ruiz'), { result: { mailed: false } });
    await t.user.selectOptions(t.who, 'Martín Ruiz');
    await t.user.click(t.dialog.getByRole('radio', { name: 'Todavía nada' }));
    await t.user.click(t.book);
    const text = 'Reserva cargada para Martín Ruiz, pero el mail no salió: avisale vos.';
    expect((await screen.findByText(text)).closest('.toast')).toHaveClass('error');
  });

  it.each([
    [undefined, 'Lo que falte lo puede pagar por Mercado Pago desde Mis reservas.'],
    [true, 'Lo que falte lo puede pagar por Mercado Pago desde Mis reservas.'],
    [false, 'Lo que falte te lo tiene que pagar en mano: tu Mercado Pago no está conectado.'],
  ])(
    'dice cómo se paga lo que falta, según si se puede cobrar por Mercado Pago: %s',
    async (canCharge, text) => {
      const { dialog } = await openWith(people('Martín Ruiz'), { rules: { canCharge } });
      expect(dialog.getByText(/^Al profesional le llega un mail/)).toHaveTextContent(text);
    },
  );

  it('la lista va en orden alfabético, sin importar las tildes ni las mayúsculas', async () => {
    const { dialog, names } = await openWith(people('Martín Ruiz', 'diego sosa', 'Zoe Paz', 'Ángela Ortiz'));
    expect(names()).toEqual(['Elegí a quién', 'Ángela Ortiz', 'diego sosa', 'Martín Ruiz', 'Zoe Paz']);
    expect(dialog.queryByLabelText('Buscar por nombre')).not.toBeInTheDocument(); // son pocos
  });

  it('con más de ocho se puede buscar por nombre, y nunca se reserva para quien no se ve', async () => {
    const { user, dialog, who, names, book } = await openWith(
      people(
        'Ana Paz',
        'Bea Gil',
        'Ciro Sosa',
        'Dana Ruiz',
        'Eva Rey',
        'Fabián Muñoz',
        'Gil Roca',
        'Inés Muñoz',
        'Zoe Ríos',
      ),
    );
    await user.click(dialog.getByRole('radio', { name: /Todo/ }));
    await user.selectOptions(who, 'Ana Paz');
    expect(book).toBeEnabled();

    const search = dialog.getByLabelText('Buscar por nombre');
    await user.type(search, 'munoz ');
    expect(names()).toEqual(['Elegí a quién (2)', 'Fabián Muñoz', 'Inés Muñoz']);
    expect(who).toHaveDisplayValue('Elegí a quién (2)');
    expect(book).toBeDisabled();
    await user.selectOptions(who, 'Inés Muñoz');
    expect(book).toBeEnabled();

    await user.type(search, 'x');
    expect(names()).toEqual(['Nadie con ese nombre']);
    expect(book).toBeDisabled();
  });
});
