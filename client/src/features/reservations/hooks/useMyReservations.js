import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reservationsApi } from '../api/reservations.api.js';

export const MY_RESERVATIONS_KEY = ['reservations', 'mine'];

export function useMyReservations() {
  return useQuery({ queryKey: MY_RESERVATIONS_KEY, queryFn: reservationsApi.mine });
}

/** "Si cancelás hoy te devolvemos $X", calculado por la API al abrir la confirmación. */
export function useRefundPreview(id) {
  return useQuery({
    queryKey: ['reservations', id, 'refund-preview'],
    queryFn: () => reservationsApi.refundPreview(id),
    enabled: Boolean(id),
    staleTime: 0,
    gcTime: 0,
  });
}

export function useCancelReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reservationsApi.cancel,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
      qc.invalidateQueries({ queryKey: ['agenda'] });
    },
  });
}
