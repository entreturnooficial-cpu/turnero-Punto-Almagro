import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { mockApi, renderApp } from '../../test/renderApp.jsx';
import { settings, tenantApi } from '../../test/fixtures.js';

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
});
