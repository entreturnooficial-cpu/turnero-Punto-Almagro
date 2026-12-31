import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { adminApi } from '../../test/admin-fixtures.js';
import { boxes } from '../../test/fixtures.js';

vi.mock('../../shared/utils/shrinkPhoto.js', () => ({
  shrinkPhoto: async (f) => f,
  shrinkLogo: async (f) => f,
}));
afterEach(() => vi.unstubAllGlobals());

const file = (name) => new File([name], `${name}.jpg`, { type: 'image/jpeg' });

/** Ajustes con el Box 1 y sus fotos, que cambian según lo que se le pide a la API. fail: en qué subida falla. */
async function open(photos, { fail } = {}) {
  let now = photos;
  let uploads = 0;
  const box = () => ({ ...boxes[0], photos: now });
  const answer = (next) => [200, ((now = next), { item: box() })];
  const url = '/catalog/boxes/b1/photos';
  const fetch = mockApi(
    adminApi({
      'GET /boxes': () => [200, { boxes: [box(), boxes[1]] }],
      [`POST ${url}`]: () => {
        uploads++;
        if (uploads === fail) return [409, { error: { message: 'Entran hasta 8 fotos.' } }];
        return answer([...now, `nueva${uploads}`]);
      },
      [`POST ${url}/b/first`]: () => answer(['b', ...now.filter((p) => p !== 'b')]),
      [`DELETE ${url}/b`]: () => answer(now.filter((p) => p !== 'b')),
    }),
  );
  renderApp('/admin/ajustes');
  const panel = within(await screen.findByRole('region', { name: 'Consultorios' }));
  const card = within(panel.getByRole('listitem', { name: 'Box 1' }));
  return { fetch, card, user: userEvent.setup() };
}
const thumbs = (card) => card.queryAllByRole('button', { name: /^Elegir la foto/ });

describe('Ajustes: las fotos de un consultorio', () => {
  it('se suman varias juntas, de a una, y queda elegida la última', async () => {
    const { fetch, card, user } = await open([]);
    expect(thumbs(card)).toHaveLength(0);
    await user.upload(card.getByLabelText('Subir fotos'), [file('uno'), file('dos')]);
    expect(await screen.findByText('Fotos guardadas.')).toBeInTheDocument();
    expect(await card.findByRole('button', { name: 'Elegir la foto 2' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(card.getByRole('img', { name: 'Box 1, foto 2 de 2' })).toHaveAttribute(
      'src',
      '/api/catalog/boxes/b1/photos/nueva2',
    );
    const sent = fetch.mock.calls.filter(([url, o]) => o.method === 'POST' && url.endsWith('/photos'));
    expect(sent.map(([, o]) => o.body.get('file').name)).toEqual(['uno.jpg', 'dos.jpg']);
  });

  it('la elegida se pone primera o se quita', async () => {
    const { card, user } = await open(['a', 'b', 'c']);
    expect(card.queryByRole('button', { name: 'Poner primera' })).toBeNull();
    await user.click(card.getByRole('button', { name: 'Elegir la foto 2' }));
    await user.click(card.getByRole('button', { name: 'Poner primera' }));
    expect(await screen.findByText('Ahora es la primera.')).toBeInTheDocument();
    expect(await card.findByRole('img', { name: 'Box 1, foto 1 de 3' })).toHaveAttribute(
      'src',
      '/api/catalog/boxes/b1/photos/b',
    );
    await user.click(card.getByRole('button', { name: 'Quitar esta foto' }));
    expect(await screen.findByText('Se quitó la foto.')).toBeInTheDocument();
    expect(await card.findByRole('img', { name: 'Box 1, foto 1 de 2' })).toHaveAttribute(
      'src',
      '/api/catalog/boxes/b1/photos/a',
    );
  });

  it('si una no se puede subir, dice por qué y las anteriores quedan', async () => {
    const { card, user } = await open([], { fail: 2 });
    await user.upload(card.getByLabelText('Subir fotos'), [file('uno'), file('dos'), file('tres')]);
    expect(await screen.findByText('Entran hasta 8 fotos.')).toBeInTheDocument();
    expect(await card.findByRole('button', { name: 'Elegir la foto 1' })).toBeInTheDocument();
    expect(thumbs(card)).toHaveLength(1);
  });

  it('con 8 fotos ya no ofrece sumar otra', async () => {
    const { card } = await open(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(thumbs(card)).toHaveLength(8);
    expect(card.queryByLabelText('Sumar')).toBeNull();
  });
});
