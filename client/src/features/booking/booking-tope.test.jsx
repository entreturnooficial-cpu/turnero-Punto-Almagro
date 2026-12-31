import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, tenantApi } from '../../test/fixtures.js';

// Con un tope chico se prueba qué pasa al llegar (el de verdad es 56: todos los días durante 8 semanas).
vi.mock('./constants.js', () => ({ MAX_DATES: 8 }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('tope de turnos por reserva', () => {
  it('avisa cuando se pasa del tope y, al llegar, no deja sumar más días', async () => {
    mockApi(tenantApi());
    renderApp('/agenda/b1?vista=dia');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Reservar Box 1 de 08:00 a 12:00/ }, { timeout: 4000 }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Reservar turno' });
    await user.click(within(dialog).getByRole('button', { name: /Agregar días/ }));
    await user.click(await within(dialog).findByRole('button', { name: /Jueves 26 de noviembre: libre/ }));
    await user.click(within(dialog).getByRole('button', { name: '8 semanas' }));

    // Miércoles y jueves durante 8 semanas: 16 turnos.
    expect(
      await within(dialog).findByText(/Son 16 turnos y se pueden reservar hasta 8 juntos/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Todo ahora/ })).toBeDisabled();

    // Sacando el jueves quedan 8: se puede pagar, pero no se suman más días.
    await user.click(within(dialog).getByRole('button', { name: /Jueves 26 de noviembre: sumado/ }));
    expect(within(dialog).getByRole('button', { name: /Todo ahora/ })).toBeEnabled();
    expect(
      within(dialog).getByRole('button', { name: /Viernes 27 de noviembre: libre, pero ya tenés el máximo/ }),
    ).toBeDisabled();
    expect(
      within(dialog).getByText('Llegaste a 8 turnos: es lo máximo que se reserva junto.'),
    ).toBeInTheDocument();
  });
});
