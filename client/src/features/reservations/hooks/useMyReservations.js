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

/** Si no se pudo (por ejemplo, se lo volvieron a cambiar), también se trae de nuevo para que vea lo último. */
export function useConfirmBoxChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reservationsApi.confirmBoxChange,
    onSettled: () => qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY }),
  });
}

/** "Si la quitás te devolvemos $X" de una máquina alquilada por horas (which = { id, machineId, start }). */
export function useMachineRefund(which) {
  return useQuery({
    queryKey: ['reservations', which?.id, 'machine-refund', which?.machineId, which?.start],
    queryFn: () => reservationsApi.machineRefund(which),
    enabled: Boolean(which),
    staleTime: 0,
    gcTime: 0,
  });
}

export function useRemoveMachine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reservationsApi.removeMachine,
    onSuccess: () => qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY }),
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
