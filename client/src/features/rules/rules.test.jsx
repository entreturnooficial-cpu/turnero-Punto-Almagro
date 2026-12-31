import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { boxes, laura, settings, tenantApi } from '../../test/fixtures.js';

afterEach(() => vi.unstubAllGlobals());

describe('reglamento', () => {
  it('muestra los consultorios, los datos del turno, los términos y la política', async () => {
    mockApi(tenantApi());
    renderApp('/reglamento');
    expect(await screen.findByRole('heading', { name: 'Box 2' })).toBeInTheDocument();
    expect(screen.getByText('Lunes a sábado')).toBeInTheDocument();
    expect(screen.getByText('4 h · $40.000')).toBeInTheDocument();
    expect(screen.getByText('Dejá el consultorio limpio y ordenado.')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`se devuelve el ${settings.lateRefundPct}%`))).toBeInTheDocument();
  });

  it('cada consultorio muestra su precio por hora; con precio propio, el turno va de cuánto a cuánto', async () => {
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

  it('las fotos de cada consultorio se pasan de a una y, al tocarlas, se ven en grande', async () => {
    const user = userEvent.setup();
    const list = [
      { ...boxes[0], photos: ['aa', 'bb'] },
      { ...boxes[1], photos: [] },
    ];
    mockApi(tenantApi({ 'GET /boxes': () => [200, { boxes: list }] }));
    renderApp('/reglamento');
    const card = (name) => within(screen.getByRole('heading', { name }).closest('article'));
    await screen.findByRole('heading', { name: 'Box 2' });
    expect(card('Box 2').queryByRole('img')).toBeNull();

    const box1 = card('Box 1');
    expect(box1.getByText('1 de 2')).toBeInTheDocument();
    expect(box1.getByRole('button', { name: 'Foto anterior' })).toHaveAttribute('aria-disabled', 'true');
    await user.click(box1.getByRole('button', { name: 'Foto siguiente' }));
    expect(box1.getByText('2 de 2')).toBeInTheDocument();
    expect(box1.getByRole('button', { name: 'Foto siguiente' })).toHaveAttribute('aria-disabled', 'true');

    const photo = box1.getByRole('img', { name: 'Box 1, foto 2 de 2' });
    expect(photo).toHaveAttribute('src', '/api/catalog/boxes/b1/photos/bb');
    await user.click(photo);
    const big = within(screen.getByRole('dialog', { name: 'Box 1' }));
    expect(big.getByText('2 de 2')).toBeInTheDocument(); // arranca en la que tocó
    await user.keyboard('{ArrowLeft}');
    expect(big.getByText('1 de 2')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('si tiene un precio arreglado, lo dice y es el mismo en todos los consultorios', async () => {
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
