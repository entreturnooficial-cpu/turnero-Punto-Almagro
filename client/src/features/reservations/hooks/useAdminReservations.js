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

/** Si no se pudo porque la reserva cambió mientras la miraba, también se trae todo de nuevo. */
function useAdminMutation(mutationFn) {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn,
    onSuccess: refresh,
    onError: (err) => {
      if (err.status) refresh();
    },
  });
}

export const useRegisterBalance = () =>
  useAdminMutation(({ id, method }) => adminReservationsApi.registerBalance(id, method));
export const useMarkRefunded = () => useAdminMutation((id) => adminReservationsApi.markRefunded(id));
export const useAdminCancel = () => useAdminMutation(reservationsApi.cancel);
