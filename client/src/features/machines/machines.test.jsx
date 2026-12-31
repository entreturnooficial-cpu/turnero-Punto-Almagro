import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { machines, tenantApi } from '../../test/fixtures.js';

afterEach(() => vi.unstubAllGlobals());

const twoMachines = [
  { ...machines[0], desc: 'Para tratamientos faciales y corporales.' },
  {
    id: 'm2',
    name: 'Depilación definitiva',
    desc: '',
    pricePerHour: 5000,
    order: 1,
    active: true,
    photos: [],
  },
  { id: 'm3', name: 'Equipo dado de baja', desc: '', pricePerHour: 1000, order: 2, active: false },
];

describe('máquinas', () => {
  it('está en el menú de arriba y muestra cada máquina con su precio por hora', async () => {
    mockApi(tenantApi({ 'GET /catalog/machines': () => [200, { machines: twoMachines }] }));
    renderApp('/agenda');
    const link = (await screen.findAllByRole('link', { name: 'Equipos' }))[0];
    await userEvent.setup().click(link);
    expect(await screen.findByRole('heading', { name: 'Equipos para alquilar' })).toBeInTheDocument();
    const radio = screen.getByRole('heading', { name: 'Radiofrecuencia' }).closest('article');
    expect(within(radio).getByText('$3.000 la hora')).toBeInTheDocument();
    expect(within(radio).getByText('Para tratamientos faciales y corporales.')).toBeInTheDocument();
    const depi = screen.getByRole('heading', { name: 'Depilación definitiva' }).closest('article');
    expect(within(depi).getByText('$5.000 la hora')).toBeInTheDocument();
    // Las que el consultorio dio de baja no aparecen.
    expect(screen.queryByText('Equipo dado de baja')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Agendá tu espacio' })).toHaveAttribute('href', '/agenda');
  });

  it('la dirección de antes (/maquinas) sigue andando', async () => {
    mockApi(tenantApi());
    const { router } = renderApp('/maquinas');
    expect(await screen.findByRole('heading', { name: 'Equipos para alquilar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/equipos');
  });

  it('si todavía no hay máquinas, lo dice', async () => {
    mockApi(tenantApi({ 'GET /catalog/machines': () => [200, { machines: [] }] }));
    renderApp('/equipos');
    expect(await screen.findByText('Todavía no hay equipos para alquilar.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Agendá tu espacio' })).not.toBeInTheDocument();
  });

  it('el reglamento lleva a «Equipos» en vez de repetir la lista', async () => {
    mockApi(tenantApi());
    renderApp('/reglamento');
    const line = await screen.findByText(/También podés sumar equipos a la reserva/);
    expect(within(line).getByRole('link', { name: 'Equipos' })).toHaveAttribute('href', '/equipos');
    expect(screen.queryByRole('heading', { name: 'Radiofrecuencia' })).not.toBeInTheDocument();
  });
});
