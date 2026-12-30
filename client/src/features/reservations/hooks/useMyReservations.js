import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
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

/** Cuánto vuelve si se quita una máquina alquilada: rental = { id, machineId, start }. */
export function useMachineRefund(rental) {
  return useQuery({
    queryKey: ['machine-refund', rental.id, rental.machineId, rental.start],
    queryFn: () => reservationsApi.machineRefund(rental),
    staleTime: 0,
    gcTime: 0,
  });
}

/** La usan la profesional y la administradora: cambia la agenda, los pagos y la reserva. */
export function useRemoveMachine() {
  const refresh = useRefreshAll();
  return useMutation({ mutationFn: reservationsApi.removeMachine, onSuccess: refresh });
}

/** Si no se pudo (por ejemplo, se lo volvieron a cambiar), también se trae de nuevo para que vea lo último. */
export function useConfirmBoxChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reservationsApi.confirmBoxChange,
    onSettled: () => qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY }),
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
