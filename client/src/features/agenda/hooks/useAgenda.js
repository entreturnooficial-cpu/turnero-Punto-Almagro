import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agendaApi } from '../api/agenda.api.js';
import { addDays, daysBetween, monthRange } from '../../../shared/utils/format.js';

export const AGENDA_KEY = ['agenda'];

/** Agenda de from a to (como mucho 42 días: un mes entero entra). Se refresca sola cada minuto. */
export function useAgendaRange({ from, to }) {
  return useQuery({
    queryKey: [...AGENDA_KEY, 'range', from, to],
    queryFn: () => agendaApi.range(from, to),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

/** Agenda de la semana que empieza en weekStart (lunes). */
export const useWeekAgenda = (weekStart) => useAgendaRange({ from: weekStart, to: addDays(weekStart, 6) });

/** La agenda que hace falta para la vista que se está mirando: el mes entero, o la semana del día elegido. */
export const useViewAgenda = (view, nav) =>
  useAgendaRange(
    view === 'mes' ? monthRange(nav.day) : { from: nav.weekStart, to: addDays(nav.weekStart, 6) },
  );

/**
 * Cómo está un horario (box, desde, hasta) en un día de la agenda, para quien reserva:
 * 'libre' (se puede reservar), 'ocupado' (es de otra persona o está bloqueado), 'tuyo' (ya lo
 * reservaste) o 'no' (cerrado, ya pasó, ese día no hay ese horario o todavía no se puede reservar
 * tan adelante). Sin datos del día devuelve undefined.
 */
export function slotState(day, boxId, start, end) {
  if (!day) return undefined;
  const items = day.boxes[boxId] ?? [];
  const it = items.find((x) => x.start === start && x.end === end);
  if (it?.kind === 'libre') return it.past || it.locked ? 'no' : 'libre';
  // Si ese día no está ese horario justo, un bloque tomado que se le cruza (por ejemplo, ocupado
  // de 8 a 14) quiere decir que está ocupado.
  const taken =
    it ?? items.find((x) => x.kind !== 'libre' && x.kind !== 'hueco' && x.start < end && x.end > start);
  if (!taken) return 'no';
  return taken.kind === 'reserva' && taken.mine ? 'tuyo' : 'ocupado';
}

/**
 * El mismo horario (box, desde, hasta) en todos los días de from a to: { [fecha]: estado } (ver
 * slotState). Sirve para fijar el turno varias semanas y para sumar otros días a la reserva.
 */
export function useSlotStates({ boxId, start, end, from, to, enabled = true }) {
  return useQuery({
    queryKey: [...AGENDA_KEY, 'slots', boxId, start, end, from, to],
    queryFn: async () => {
      const dates = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
      const byDate = await agendaApi.days(dates);
      return Object.fromEntries(dates.map((d) => [d, slotState(byDate[d], boxId, start, end)]));
    },
    // Al ampliar el rango (otra semana, otro día) sigue mostrando lo que ya sabía mientras busca.
    placeholderData: keepPreviousData,
    enabled,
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
