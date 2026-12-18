import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { tenantApi } from '../../test/fixtures.js';
import { SiteGate } from '../../app/SiteGate.jsx';
import { Brand } from '../ui/Brand.jsx';
import { currentAddressFor } from './useSite.js';
import { gcalUrl } from '../../features/reservations/utils/reservations.js';

const almagro = {
  slug: 'puntoalmagro',
  name: 'Punto Almagro',
  subtitle: 'Consultorios y gabinetes',
  tagline: 'Tu espacio para atender',
  accreditation: '',
  brand: '',
  url: 'https://puntoalmagro.entreturno.com.ar',
};

function renderGate() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SiteGate>
        <Brand />
        <p>La página</p>
      </SiteGate>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('el consultorio de la dirección', () => {
  it('muestra su nombre y su descripción corta, en la marca y en el título de la pestaña', async () => {
    mockApi({ ...tenantApi(), 'GET /public/site': () => [200, almagro] });
    renderApp('/mis-reservas');
    expect(await screen.findByText('Punto Almagro')).toBeInTheDocument();
    expect(screen.getByText('Consultorios y gabinetes')).toBeInTheDocument();
    // El lema es para la pantalla de entrada, no para la barra de arriba.
    expect(screen.queryByText('Tu espacio para atender')).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Mis reservas · Punto Almagro'));
    // Lo que no es una pantalla también lo usa: el turno en Google Calendar lleva el nombre.
    const url = gcalUrl({ date: '2026-12-01', start: 480, end: 720, box: { name: 'Box 2' } });
    expect(new URL(url).searchParams.get('text')).toBe('Turno Box 2 · Punto Almagro');
  });

  it('sin descripción corta, dice para qué es la página', async () => {
    mockApi({ 'GET /public/site': () => [200, { ...almagro, subtitle: '' }] });
    renderGate();
    expect(await screen.findByText('Punto Almagro')).toBeInTheDocument();
    expect(screen.getByText('Alquiler de boxes')).toBeInTheDocument();
  });

  it('con su logo, la marca, la entrada y el ícono de la pestaña son los suyos', async () => {
    const conLogo = { ...almagro, brand: '/marcas/puntoalmagro' };
    mockApi({ 'GET /public/site': () => [200, conLogo] });
    const { container } = renderGate();
    expect(await screen.findByText('Punto Almagro')).toBeInTheDocument();
    expect(container.querySelector('img.brand-mark').getAttribute('src')).toBe(
      '/marcas/puntoalmagro/isotipo.png',
    );
    expect(container.querySelector('.brand-mark svg')).toBeNull();
    await waitFor(() =>
      expect(document.head.querySelector('link[rel="icon"]').getAttribute('href')).toBe(
        '/marcas/puntoalmagro/favicon.png',
      ),
    );
    expect(document.head.querySelector('link[rel="apple-touch-icon"]').getAttribute('href')).toBe(
      '/marcas/puntoalmagro/apple-touch-icon.png',
    );

    mockApi({ 'GET /auth/session': () => [200, { user: null }], 'GET /public/site': () => [200, conLogo] });
    renderApp('/ingresar');
    const logo = await screen.findByAltText('Punto Almagro · Consultorios y gabinetes');
    expect(logo.getAttribute('src')).toBe('/marcas/puntoalmagro/logo.png');
  });

  it('sin logo, lleva la marca general (tres columnas, los boxes)', async () => {
    mockApi({ 'GET /public/site': () => [200, almagro] });
    const { container } = renderGate();
    expect(await screen.findByText('Punto Almagro')).toBeInTheDocument();
    expect(container.querySelector('.brand-mark svg')).toBeInTheDocument();
    expect(container.querySelector('img.brand-mark')).toBeNull();
  });

  it('si la dirección no es de ningún consultorio, lo dice y no muestra la página', async () => {
    mockApi({
      'GET /public/site': () => [
        404,
        { error: { code: 'SITE_NOT_FOUND', message: 'No corresponde a ningún consultorio.' } },
      ],
    });
    renderGate();
    expect(await screen.findByText('Esta dirección no es de ningún consultorio')).toBeInTheDocument();
    expect(screen.queryByText('La página')).not.toBeInTheDocument();
  });

  it('si no se puede averiguar el consultorio, la página se muestra igual', async () => {
    mockApi({ 'GET /public/site': () => [500, { error: { code: 'ERROR', message: 'Se cayó' } }] });
    renderGate();
    expect(await screen.findByText('La página')).toBeInTheDocument();
  });
});

describe('la pantalla de entrada', () => {
  const nadie = { 'GET /auth/session': () => [200, { user: null }] };
  const habilitado =
    'Consultorios y gabinetes habilitados por el Gobierno de la Ciudad y el Ministerio de Salud.';

  it('lleva el lema y las habilitaciones del consultorio', async () => {
    mockApi({ ...nadie, 'GET /public/site': () => [200, { ...almagro, accreditation: habilitado }] });
    renderApp('/ingresar');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tu espacio para atender' }),
    ).toBeInTheDocument();
    expect(screen.getByText(`${habilitado} Reservás por turnos y pagás online.`)).toBeInTheDocument();
  });

  it('si el consultorio no cargó lema ni habilitaciones, dice para qué es la página', async () => {
    mockApi({ ...nadie, 'GET /public/site': () => [200, { ...almagro, tagline: '', accreditation: '' }] });
    renderApp('/ingresar');
    expect(await screen.findByText('Punto Almagro')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tu box en el consultorio, reservado en tres toques.' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Espacios equipados\. Ves solo los horarios libres/)).toBeInTheDocument();
    expect(screen.queryByText(/habilitad/)).not.toBeInTheDocument();
  });
});

describe('una dirección que el consultorio ya no usa', () => {
  const at = (href) => {
    const u = new URL(href);
    return { hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash };
  };

  it('lleva a la vigente, en la misma pantalla', () => {
    const loc = at('https://yanina.entreturno.com.ar/reservas?ver=1#arriba');
    expect(currentAddressFor(almagro, loc)).toBe(
      'https://puntoalmagro.entreturno.com.ar/reservas?ver=1#arriba',
    );
  });

  it('no se mueve si ya está en la vigente, en la compu o en otra dirección de prueba', () => {
    for (const href of [
      'https://puntoalmagro.entreturno.com.ar/',
      'http://localhost:5173/',
      'http://puntoalmagro.localhost:5173/',
      'https://entreturno-boxes.pages.dev/',
    ]) {
      expect(currentAddressFor(almagro, at(href))).toBeNull();
    }
    expect(currentAddressFor({ ...almagro, url: '' }, at('https://yanina.entreturno.com.ar/'))).toBeNull();
  });
});
