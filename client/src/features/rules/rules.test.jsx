import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { boxes, laura, settings, tenantApi } from '../../test/fixtures.js';

afterEach(() => vi.unstubAllGlobals());

describe('reglamento', () => {
  it('muestra los boxes, los datos del turno, los términos y la política', async () => {
    mockApi(tenantApi());
    renderApp('/reglamento');
    expect(await screen.findByRole('heading', { name: 'Box 2' })).toBeInTheDocument();
    expect(screen.getByText('Lunes a sábado')).toBeInTheDocument();
    expect(screen.getByText('4 h · $40.000')).toBeInTheDocument();
    expect(screen.getByText('Dejá el box limpio y ordenado.')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`se devuelve el ${settings.lateRefundPct}%`))).toBeInTheDocument();
  });

  it('cada box muestra su precio por hora; con precio propio, el turno va de cuánto a cuánto', async () => {
    mockApi(
      tenantApi({ 'GET /boxes': () => [200, { boxes: [boxes[0], { ...boxes[1], pricePerHour: 12000 }] }] }),
    );
    renderApp('/reglamento');
    const box2 = (await screen.findByRole('heading', { name: 'Box 2' })).closest('article');
    expect(within(box2).getByText('$12.000 la hora')).toBeInTheDocument();
    const box1 = screen.getByRole('heading', { name: 'Box 1' }).closest('article');
    expect(within(box1).getByText('$10.000 la hora')).toBeInTheDocument();
    expect(screen.getByText('4 h · $40.000 a $48.000')).toBeInTheDocument();
  });

  it('si tiene un precio arreglado, lo dice y es el mismo en todos los boxes', async () => {
    const tenant = { ...laura, agreedPrice: 5000 };
    mockApi(
      tenantApi({
        'GET /auth/session': () => [200, { user: tenant }],
        'GET /boxes': () => [200, { boxes: [boxes[0], { ...boxes[1], pricePerHour: 12000 }] }],
      }),
    );
    renderApp('/reglamento');
    expect(await screen.findByText(/Tenés un precio arreglado/)).toHaveTextContent('$5.000 la hora');
    expect(await screen.findAllByText('$5.000 la hora')).not.toHaveLength(0);
    expect(screen.queryByText('$12.000 la hora')).toBeNull();
    expect(screen.getByText('4 h · $20.000')).toBeInTheDocument();
  });
});
