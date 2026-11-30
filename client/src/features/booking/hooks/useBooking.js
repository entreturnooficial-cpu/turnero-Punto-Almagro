import { useMutation, useQueryClient } from '@tanstack/react-query';
import { bookingApi } from '../api/booking.api.js';

/** Después de reservar o pagar, la agenda y Mis reservas se vuelven a pedir. */
function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['agenda'] });
    qc.invalidateQueries({ queryKey: ['reservations'] });
  };
}

export function useBook() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: bookingApi.book, onSettled: refresh });
}
