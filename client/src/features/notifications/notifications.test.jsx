import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { NOW, tenantApi } from '../../test/fixtures.js';
import { adminApi } from '../../test/admin-fixtures.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const inbox = {
  unread: 2,
  notifications: [
    {
      id: 'n1',
      text: 'Pago verificado · reserva confirmada',
      read: false,
      createdAt: '2026-11-25T12:30:00Z',
    },
    {
      id: 'n2',
      text: '¡Se liberó un horario que esperabas!',
      read: false,
      createdAt: '2026-11-25T11:00:00Z',
    },
    { id: 'n3', text: 'Reserva confirmada · Mar 24/11', read: true, createdAt: '2026-11-20T15:00:00Z' },
  ],
};

describe('campanita de avisos', () => {
  it('muestra cuántos avisos hay sin leer y al abrirla los marca como leídos', async () => {
    let read = false;
    const fetch = mockApi(
      tenantApi({
        'GET /notifications': () => [200, read ? { ...inbox, unread: 0 } : inbox],
        'POST /notifications/read': () => {
          read = true;
          return [204, null];
        },
      }),
    );
    renderApp('/agenda');
    const user = userEvent.setup();
    const bell = await screen.findByRole('button', { name: 'Avisos (2 sin leer)' });
    await user.click(bell);
    const dialog = screen.getByRole('dialog', { name: 'Avisos' });
    expect(within(dialog).getAllByText(/Nuevo:/)).toHaveLength(2);
    expect(within(dialog).getByText('25/11 09:30')).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(([url, o]) => o.method === 'POST' && url.endsWith('/notifications/read')),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Avisos' })).toBeInTheDocument();
    // La inquilina no ve los mails del sistema
    expect(within(dialog).queryByRole('button', { name: /Mails enviados/ })).not.toBeInTheDocument();
  });

  it('sin avisos lo dice', async () => {
    mockApi(tenantApi());
    renderApp('/agenda');
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Avisos' }));
    expect(screen.getByText('No tenés avisos.')).toBeInTheDocument();
  });

  it('la administradora ve los mails que mandó el sistema', async () => {
    mockApi(
      adminApi({
        'GET /notifications/emails': () => [
          200,
          {
            emails: [
              {
                id: 'm1',
                to: 'laura@demo.com',
                subject: 'Reserva confirmada',
                body: 'Hola Laura:\n\nTu reserva quedó confirmada.',
                provider: 'consola',
                status: 'enviado',
                at: '2026-11-25T12:00:00Z',
              },
            ],
          },
        ],
      }),
    );
    renderApp('/admin/agenda');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Avisos' }));
    await user.click(screen.getByRole('button', { name: /Mails enviados/ }));
    const dialog = screen.getByRole('dialog', { name: 'Mails enviados' });
    expect(await within(dialog).findByText('Reserva confirmada')).toBeInTheDocument();
    expect(within(dialog).getByText('Para laura@demo.com')).toBeInTheDocument();
    expect(within(dialog).getByText(/quedan registrados acá pero no salen/)).toBeInTheDocument();
  });
});
