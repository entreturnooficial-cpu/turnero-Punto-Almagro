import { useMutation, useQuery } from '@tanstack/react-query';
import { machinesApi } from '../api/machines.api.js';

/** Las horas de un turno para esa máquina. Se piden siempre de nuevo: otra profesional la puede haber tomado. */
export function useMachineHours(turnId, machineId) {
  return useQuery({
    queryKey: ['machine-hours', machineId, turnId],
    queryFn: () => machinesApi.hours({ turnId, machineId }),
    enabled: Boolean(turnId),
    staleTime: 0,
    gcTime: 0,
  });
}

export function useRentMachine() {
  return useMutation({ mutationFn: machinesApi.rent });
}
