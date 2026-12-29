import { useMutation, useQuery } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { adminReservationsApi, reservationsApi } from '../api/reservations.api.js';

/** Detalle completo de una reserva (con el contacto del inquilino). */
export function useReservation(id) {
  return useQuery({
    queryKey: ['reservations', 'detail', id],
    queryFn: () => adminReservationsApi.get(id),
    enabled: Boolean(id),
  });
}

/** Reservas con filtros (status, boxId, tenantId, from, to). */
export function useBookings(filters) {
  return useQuery({ queryKey: ['bookings', filters], queryFn: () => adminReservationsApi.list(filters) });
}

function useAdminMutation(mutationFn) {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn, onSuccess: refresh });
}

export const useRegisterBalance = () =>
  useAdminMutation(({ id, method }) => adminReservationsApi.registerBalance(id, method));
export const useMarkRefunded = () => useAdminMutation((id) => adminReservationsApi.markRefunded(id));
export const useAdminCancel = () => useAdminMutation((id) => reservationsApi.cancel(id));
export const useAdminRemoveMachine = () => useAdminMutation(reservationsApi.removeMachine);
