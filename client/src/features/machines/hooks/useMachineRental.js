import { useMutation, useQuery } from '@tanstack/react-query';
import { money } from '../../../shared/utils/format.js';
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

/** shown: lo que se mostró que iba a pagar. Si el precio cambió mientras elegía, no se va a pagar: se dice. */
export function useRentMachine() {
  return useMutation({
    mutationFn: async ({ shown, ...data }) => {
      const checkout = await machinesApi.rent(data);
      if (checkout.amount !== shown)
        throw new Error(
          `El precio del equipo cambió: ahora son ${money(checkout.amount)}. Elegí las horas de nuevo para pagarlo.`,
        );
      return checkout;
    },
  });
}
