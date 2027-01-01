import { describe, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { RequireAuth, RequireRole, RequireApproved, PublicOnly, HomeRedirect } from './guards.jsx';

const page = (text) => <p>{text}</p>;

/** Arma la app con una sesión ya conocida (sin pedirla a la API) y entra por `path`. */
function renderAt(path, user) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['session'], user);
  const router = createMemoryRouter(
    [
      { path: '/', element: <HomeRedirect /> },
      { element: <PublicOnly />, children: [{ path: '/ingresar', element: page('Pantalla de ingreso') }] },
      {
        element: <RequireAuth />,
        children: [
          { path: '/cuenta', element: page('Estado de la cuenta') },
          {
            element: <RequireRole role="tenant" />,
            children: [
              {
                element: <RequireApproved />,
                children: [{ path: '/agenda', element: page('Agenda inquilino') }],
              },
              {
                element: <RequireApproved orSuspended />,
                children: [{ path: '/mis-reservas', element: page('Mis reservas') }],
              },
            ],
          },
          {
            element: <RequireRole role="admin" />,
            children: [{ path: '/admin/agenda', element: page('Agenda admin') }],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const laura = { name: 'Laura', role: 'tenant', status: 'aprobado' };
const carolina = { name: 'Carolina', role: 'tenant', status: 'pendiente' };
const yanina = { name: 'Yanina', role: 'admin', status: 'aprobado' };

describe('guards de rutas', () => {
  it('sin sesión manda a ingresar', async () => {
    renderAt('/agenda', null);
    expect(await screen.findByText('Pantalla de ingreso')).toBeInTheDocument();
  });

  it('cada rol entra a su inicio', async () => {
    renderAt('/', yanina);
    expect(await screen.findByText('Agenda admin')).toBeInTheDocument();
  });

  it('un inquilino no entra al panel de la administradora', async () => {
    renderAt('/admin/agenda', laura);
    expect(await screen.findByText('Agenda inquilino')).toBeInTheDocument();
  });

  it('un inquilino sin aprobar ve el estado de su cuenta (RN01)', async () => {
    renderAt('/agenda', carolina);
    expect(await screen.findByText('Estado de la cuenta')).toBeInTheDocument();
  });

  it('con la cuenta suspendida ve lo que ya reservó, pero no la agenda', async () => {
    const suspended = { ...laura, status: 'suspendido' };
    renderAt('/mis-reservas', suspended);
    expect(await screen.findByText('Mis reservas')).toBeInTheDocument();
    cleanup();
    renderAt('/agenda', suspended);
    expect(await screen.findByText('Estado de la cuenta')).toBeInTheDocument();
    cleanup();
    renderAt('/mis-reservas', carolina);
    expect(await screen.findByText('Estado de la cuenta')).toBeInTheDocument();
  });

  it('con sesión, ingresar lleva al inicio', async () => {
    renderAt('/ingresar', laura);
    expect(await screen.findByText('Agenda inquilino')).toBeInTheDocument();
  });
});
