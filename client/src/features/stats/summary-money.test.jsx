import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { boxes } from '../../test/fixtures.js';
import { adminApi, stats } from '../../test/admin-fixtures.js';

afterEach(() => vi.unstubAllGlobals());

describe('resumen: la plata y los recordatorios', () => {
  it('un consultorio desactivado que cobró este mes figura, y dice que está desactivado', async () => {
    const byBox = [
      { box: { ...boxes[0], active: true }, income: 200000 },
      { box: { ...boxes[1], active: false }, income: 120000 },
    ];
    mockApi(adminApi({ 'GET /stats': () => [200, stats({ byBox })] }));
    renderApp('/admin/resumen');
    expect(await screen.findByRole('img', { name: 'Box 2: $120.000' })).toBeInTheDocument();
    expect(screen.getAllByText('Desactivado')).toHaveLength(1);
    expect(screen.getByText('Desactivado').parentElement).toHaveTextContent('Box 2');
  });

  it('«Saldos por cobrar» lleva a Pagos, donde están uno por uno', async () => {
    mockApi(adminApi());
    renderApp('/admin/resumen');
    await userEvent.setup().click(await screen.findByRole('button', { name: /Saldos por cobrar/ }));
    expect(await screen.findByRole('heading', { name: 'Pagos', level: 1 })).toBeInTheDocument();
  });

  it.each([
    [{ sent: 1, failed: 0 }, 'ok', 'Se envió 1 recordatorio.'],
    [{ sent: 2 }, 'ok', 'Se enviaron 2 recordatorios.'],
    [
      { sent: 0, failed: 1 },
      'error',
      'No se pudo mandar el recordatorio: falló el envío de mails. Probá de nuevo en un rato.',
    ],
    [
      { sent: 0, failed: 2 },
      'error',
      'No se pudo mandar ninguno de los 2 recordatorios: falló el envío de mails. Probá de nuevo en un rato.',
    ],
    [
      { sent: 3, failed: 1 },
      'error',
      'Se enviaron 3 recordatorios, pero 1 no salió. Probá de nuevo en un rato.',
    ],
    [
      { sent: 1, failed: 2 },
      'error',
      'Se envió 1 recordatorio, pero 2 no salieron. Probá de nuevo en un rato.',
    ],
    [
      { sent: 0, failed: 0 },
      'info',
      'No hay recordatorios para mandar: mañana no hay turnos confirmados o ya se avisaron.',
    ],
  ])('recordatorios %o: dice lo que pasó', async (answer, kind, text) => {
    mockApi(adminApi({ 'POST /stats/reminders': () => [200, answer] }));
    renderApp('/admin/resumen');
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: /Enviar recordatorios de mañana/ }));
    expect((await screen.findByText(text)).closest('.toast')).toHaveClass(kind);
  });
});
