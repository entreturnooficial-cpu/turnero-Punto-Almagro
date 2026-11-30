import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agendaApi } from '../api/agenda.api.js';
import { addDays } from '../../../shared/utils/format.js';

export const AGENDA_KEY = ['agenda'];

/** Agenda de la semana que empieza en weekStart (lunes). Se refresca sola cada minuto. */
export function useWeekAgenda(weekStart) {
  return useQuery({
    queryKey: [...AGENDA_KEY, 'week', weekStart],
    queryFn: () => agendaApi.range(weekStart, addDays(weekStart, 6)),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/**
 * Si el mismo horario está libre en las próximas semanas (reserva fija semanal).
 * Devuelve [{ date, ok }] con una fecha por semana.
 */
export function useSeries({ boxId, date, start, end, weeks }) {
  const dates = Array.from({ length: weeks }, (_, i) => addDays(date, i * 7));
  return useQuery({
    queryKey: [...AGENDA_KEY, 'series', boxId, date, start, end, weeks],
    queryFn: async () => {
      const byDate = await agendaApi.days(dates);
      return dates.map((d) => ({
        date: d,
        ok: (byDate[d]?.boxes[boxId] ?? []).some(
          (it) => it.kind === 'libre' && !it.past && it.start === start && it.end === end,
        ),
      }));
    },
    enabled: weeks > 1,
  });
}

/** "Avisame si se libera": entra o sale de la lista de espera de un horario ocupado. */
export function useToggleWait() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: agendaApi.toggleWait,
    onSuccess: () => qc.invalidateQueries({ queryKey: AGENDA_KEY }),
  });
}
