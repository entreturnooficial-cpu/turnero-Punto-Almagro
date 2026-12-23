import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useRefreshAll } from './useRefreshAll.js';

describe('useRefreshAll', () => {
  it('vuelve a pedir lo que se está mostrando, menos la sesión y la consulta a ARCA', async () => {
    const calls = { invoices: vi.fn(() => 1), session: vi.fn(() => 1), 'invoice-review': vi.fn(() => 1) };
    const qc = new QueryClient();
    const { result } = renderHook(
      () => {
        // Las tres en pantalla a la vez: es lo que pasa mientras se cierra el cartel de ARCA.
        useQuery({ queryKey: ['invoices', 'x'], queryFn: calls.invoices });
        useQuery({ queryKey: ['session'], queryFn: calls.session });
        useQuery({ queryKey: ['invoice-review', 'f1'], queryFn: calls['invoice-review'] });
        return useRefreshAll();
      },
      { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> },
    );
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    await act(() => result.current());
    expect(calls.invoices).toHaveBeenCalledTimes(2);
    expect(calls.session).toHaveBeenCalledTimes(1);
    expect(calls['invoice-review']).toHaveBeenCalledTimes(1);
  });
});
