import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { routes } from '../app/router.jsx';
import { ToastProvider } from '../shared/ui/Toast.jsx';

/**
 * API falsa: handlers = { 'POST /auth/login': (body, query) => [status, json] }.
 * query son los parámetros de la URL (URLSearchParams). Devuelve el mock de fetch para revisar qué se llamó.
 */
export function mockApi(handlers) {
  const fetch = vi.fn(async (url, opts = {}) => {
    const path = String(url)
      .replace(/^\/api/, '')
      .split('?')[0];
    const key = `${opts.method ?? 'GET'} ${path}`;
    const handler = handlers[key];
    if (!handler)
      return { ok: false, status: 404, json: async () => ({ error: { message: `Sin mock: ${key}` } }) };
    const body = opts.body && typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body;
    const query = new URL(String(url), 'http://localhost').searchParams;
    const [status, json] = await handler(body, query);
    return { ok: status < 400, status, json: async () => json };
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** La app completa en memoria, entrando por `path`. */
export function renderApp(path) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...utils, router, qc };
}
