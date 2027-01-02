import { useMutation, useQuery } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { adminReservationsApi, reservationsApi } from '../api/reservations.api.js';

/** Detalle completo de una reserva (con el contacto del inquilino y, de una cancelada, lo que falta devolver: refundLeft). */
export function useReservation(id) {
  return useQuery({
    queryKey: ['reservations', 'detail', id],
    queryFn: () => adminReservationsApi.get(id),
    enabled: Boolean(id),
  });
}

/**
 * Trae todo de nuevo, también si no se pudo porque la reserva cambió mientras la miraba. No se lo espera: la ventana no se
 * puede cerrar hasta que termine, y con poca señal quedaba trabada después de haberlo hecho.
 */
function useAdminMutation(mutationFn) {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn,
    onSuccess: () => void refresh(),
    onError: (err) => {
      if (err.status) refresh();
    },
  });
}

export const useRegisterBalance = () =>
  useAdminMutation(({ id, method }) => adminReservationsApi.registerBalance(id, method));
export const useMarkRefunded = () => useAdminMutation((id) => adminReservationsApi.markRefunded(id));
export const useAdminCancel = () => useAdminMutation(reservationsApi.cancel);
export const useRemoveLate = () => useAdminMutation((id) => adminReservationsApi.removeLate(id));
