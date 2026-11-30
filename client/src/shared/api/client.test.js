import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, ApiError } from './client.js';

const respond = (status, body) =>
  vi.fn().mockResolvedValue({ ok: status < 400, status, json: () => Promise.resolve(body) });

afterEach(() => vi.unstubAllGlobals());

describe('cliente de la API', () => {
  it('manda la cookie y JSON, y devuelve el cuerpo', async () => {
    const fetch = respond(200, { user: { name: 'Laura' } });
    vi.stubGlobal('fetch', fetch);
    const res = await api.post('/auth/login', { email: 'a@b.com' });
    expect(res.user.name).toBe('Laura');
    const [url, opts] = fetch.mock.calls[0];
    expect(url).toBe('/api/auth/login');
    expect(opts).toMatchObject({ method: 'POST', credentials: 'include', body: '{"email":"a@b.com"}' });
    expect(opts.headers['Content-Type']).toBe('application/json');
  });

  it('arma la query sin valores vacíos', async () => {
    const fetch = respond(200, {});
    vi.stubGlobal('fetch', fetch);
    await api.get('/bookings', { query: { status: 'pendiente', boxId: undefined, from: '' } });
    expect(fetch.mock.calls[0][0]).toBe('/api/bookings?status=pendiente');
  });

  it('convierte los errores de la API en ApiError con su mensaje', async () => {
    vi.stubGlobal(
      'fetch',
      respond(409, { error: { code: 'CONFLICT', message: 'Ese horario ya no está libre.' } }),
    );
    const err = await api.post('/bookings', {}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'CONFLICT', message: 'Ese horario ya no está libre.' });
  });

  it('avisa si no hay conexión', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const err = await api.get('/health').catch((e) => e);
    expect(err.code).toBe('NETWORK');
    expect(err.message).toMatch(/No pudimos conectarnos/);
  });

  it('204 devuelve null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 204 }));
    expect(await api.post('/auth/logout')).toBeNull();
  });
});
