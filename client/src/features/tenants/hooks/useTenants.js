import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { tenantsApi } from '../api/tenants.api.js';

/** Inquilinos (todos, o solo los de un estado). */
export function useTenants(status) {
  return useQuery({ queryKey: ['users', status ?? 'todos'], queryFn: () => tenantsApi.list(status) });
}

/** Cada cuánto se fija si ya llegó el domicilio (ms). ARCA suele contestar en uno a tres segundos. */
const ADDRESS_WAITS = [2000, 3000, 5000, 10_000];

/** Al aprobarla, el servidor busca su domicilio fiscal en ARCA por detrás: solo si le hace falta y no lo tiene. */
const waitsForAddress = (user) =>
  user?.status === 'aprobado' &&
  Boolean(user.cuit) &&
  user.ivaCondition !== 'consumidor_final' &&
  !user.address?.trim();

/**
 * Vuelve a pedir las profesionales hasta que aparece el domicilio, así se ve sin recargar la página. Si ARCA no
 * lo tiene o no contesta, deja de insistir.
 */
async function followAddress(qc, id) {
  for (const ms of ADDRESS_WAITS) {
    await new Promise((done) => setTimeout(done, ms));
    await qc.invalidateQueries({ queryKey: ['users'] });
    const user = qc.getQueryData(['users', 'todos'])?.find((u) => u.id === id);
    if (!waitsForAddress(user)) break;
  }
  // Facturación también dice a quién le falta el domicilio.
  await qc.invalidateQueries({ queryKey: ['invoices'] });
}

/** Aprobar, rechazar, suspender o volver a habilitar una cuenta (le llega un mail). */
export function useSetUserStatus() {
  const refresh = useRefreshAll();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }) => tenantsApi.setStatus(id, status),
    onSuccess: ({ user }) => {
      refresh();
      if (waitsForAddress(user)) void followAddress(qc, user.id);
    },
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
