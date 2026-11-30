import { useMutation, useQuery } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { tenantsApi } from '../api/tenants.api.js';

/** Inquilinos (todos, o solo los de un estado). */
export function useTenants(status) {
  return useQuery({ queryKey: ['users', status ?? 'todos'], queryFn: () => tenantsApi.list(status) });
}

/** Aprobar, rechazar, suspender o volver a habilitar una cuenta (le llega un mail). */
export function useSetUserStatus() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, status }) => tenantsApi.setStatus(id, status),
    onSuccess: refresh,
  });
}

/** Ficha: lo abonado, horas usadas, cancelaciones y próximos turnos. */
export function useTenantSummary(id) {
  return useQuery({
    queryKey: ['users', 'summary', id],
    queryFn: () => tenantsApi.summary(id),
    enabled: Boolean(id),
  });
}
