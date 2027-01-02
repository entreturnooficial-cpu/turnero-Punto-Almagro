import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { reservationsApi } from '../api/reservations.api.js';

export const MY_RESERVATIONS_KEY = ['reservations', 'mine'];

export function useMyReservations() {
  return useQuery({ queryKey: MY_RESERVATIONS_KEY, queryFn: reservationsApi.mine });
}

/**
 * Lo que se pregunta antes de una acción. Si ya no se puede (la canceló la administración, el turno empezó), además de
 * decirlo se trae de nuevo la reserva: la pantalla de atrás seguía mostrándola como antes.
 */
function useAsk(ask) {
  const qc = useQueryClient();
  return () =>
    ask().catch((err) => {
      if (err.status) {
        qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
        qc.invalidateQueries({ queryKey: ['reservations', 'detail'] });
      }
      throw err;
    });
}

/** "Si cancelás hoy te devolvemos $X", calculado por la API al abrir la confirmación. */
export function useRefundPreview(id) {
  return useQuery({
    queryKey: ['reservations', id, 'refund-preview'],
    queryFn: useAsk(() => reservationsApi.refundPreview(id)),
    staleTime: 0,
    gcTime: 0,
  });
}

/** Cuánto vuelve si se quita una máquina alquilada: rental = { id, machineId, start }. */
export function useMachineRefund(rental) {
  return useQuery({
    queryKey: ['machine-refund', rental.id, rental.machineId, rental.start],
    queryFn: useAsk(() => reservationsApi.machineRefund(rental)),
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * La usan la profesional y la administradora: cambia la agenda, los pagos y la reserva. No se espera a traer todo de nuevo: la
 * ventana no se puede cerrar hasta que termine, y con poca señal quedaba trabada después de haberlo hecho.
 */
export function useRemoveMachine() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: reservationsApi.removeMachine,
    onSuccess: () => void refresh(),
    onError: (err) => {
      if (err.status) refresh();
    },
  });
}

/**
 * Si no se pudo (por ejemplo, se lo volvieron a cambiar), también se trae de nuevo para que vea lo último. No se espera
 * a que llegue: sin conexión, el aviso de que no se pudo tardaba lo que tardan los reintentos.
 */
export function useConfirmBoxChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reservationsApi.confirmBoxChange,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
    },
  });
}

/**
 * onCancelled avisa aunque ya se haya cerrado la ventana. Si falla también se trae todo de nuevo: pudo haber cambiado
 * mientras miraba, o haberse cancelado igual y perderse la respuesta.
 */
export function useCancelReservation(onCancelled) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: reservationsApi.cancel,
    onSuccess: onCancelled,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
      qc.invalidateQueries({ queryKey: ['agenda'] });
    },
  });
}
