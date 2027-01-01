import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi, refund } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

async function open(data, answer = [200, { refund: { id: 'f1', status: 'hecha' } }]) {
  let list = [refund(data)];
  const posts = [];
  mockApi(
    adminApi({
      'GET /refunds': () => [200, { refunds: list }],
      'POST /refunds/f1/done': () => {
        posts.push('f1');
        if (answer[0] === 200) list = [];
        return answer;
      },
    }),
  );
  renderApp('/admin/pagos');
  return { posts, user: userEvent.setup() };
}

describe('«Ya la devolví»', () => {
  it.each([
    [{}, 'Ya la devolví', /se la devolviste en efectivo, y sale de esta lista\. No se puede deshacer\./],
    [
      { method: 'mp', status: 'fallida', lastError: 'x' },
      'Ya la devolví yo',
      /el sistema no la intenta más\. No se puede deshacer\./,
    ],
  ])('pregunta antes de darla por hecha (%o)', async (data, button, explains) => {
    const { posts, user } = await open(data);
    await user.click(await screen.findByRole('button', { name: button }));
    const ask = screen.getByRole('dialog', { name: '¿Ya le devolviste $40.000 a Laura Gómez?' });
    expect(ask).toHaveTextContent(explains);
    await user.click(within(ask).getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(posts).toEqual([]);

    await user.click(screen.getByRole('button', { name: button }));
    await user.click(screen.getByRole('button', { name: 'Sí, ya la devolví' }));
    expect(
      await screen.findByText('Devolución de $40.000 registrada. Se le avisó a Laura Gómez.'),
    ).toBeInTheDocument();
    expect(posts).toEqual(['f1']);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('No hay devoluciones pendientes.')).toBeInTheDocument();
  });

  it('si no se pudo registrar lo dice, y la devolución sigue en la lista', async () => {
    const { user } = await open({}, [500, { error: { message: 'No se pudo.' } }]);
    await user.click(await screen.findByRole('button', { name: 'Ya la devolví' }));
    await user.click(screen.getByRole('button', { name: 'Sí, ya la devolví' }));
    expect(await screen.findByText('No se pudo.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Ya la devolví' })).toBeEnabled();
  });
});

describe('por qué no salió una devolución', () => {
  it.each([
    [
      'tu Mercado Pago no está conectado. Conectalo en Ajustes y la devolución sale sola',
      'Mercado Pago no la pudo hacer: tu Mercado Pago no está conectado. Conectalo en Ajustes y la devolución sale sola.',
    ],
    // Las que se anotaron antes venían con su punto.
    ['No hay saldo.', 'Mercado Pago no la pudo hacer: No hay saldo. Se reintenta sola.'],
    [undefined, 'Mercado Pago no la pudo hacer: sin respuesta. Se reintenta sola.'],
  ])('«%s» termina con un solo punto', async (lastError, text) => {
    await open({ method: 'mp', status: 'fallida', lastError });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
