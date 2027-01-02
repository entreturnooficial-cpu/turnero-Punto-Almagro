import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agendaApi } from '../api/agenda.api.js';
import { addDays, daysBetween, monthRange, startOfWeek, today } from '../../../shared/utils/format.js';
import { useSettings } from '../../settings/index.js';
import { outlook } from '../utils/one-box.js';

export const AGENDA_KEY = ['agenda'];

/** Agenda de lo que se está mirando (nav): el mes entero, o la semana del día elegido. Se refresca sola cada minuto. */
export function useViewAgenda({ view, day, weekStart }) {
  const { from, to } = view === 'mes' ? monthRange(day) : { from: weekStart, to: addDays(weekStart, 6) };
  return useQuery({
    queryKey: [...AGENDA_KEY, 'range', from, to],
    queryFn: () => agendaApi.range(from, to),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

function useRange(from, to, enabled) {
  return useQuery({
    queryKey: [...AGENDA_KEY, 'range', from, to],
    queryFn: () => agendaApi.range(from, to),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    enabled,
  });
}

/** Las próximas dos semanas desde hoy, para la portada (utils/one-box.js). */
export function useUpcoming({ enabled = true } = {}) {
  return useRange(today(), addDays(today(), 13), enabled);
}

const MONTH = 28; // de a cuántos días se busca más adelante

/** El primer turno libre de esos boxes pasadas las dos semanas que ya se vieron, de a cuatro semanas y hasta last. */
async function findLater(ids, last) {
  const found = {};
  for (let from = addDays(today(), 14); from <= last; from = addDays(from, MONTH)) {
    const missing = ids.filter((id) => !found[id]);
    if (!missing.length) break;
    const to = addDays(from, MONTH - 1);
    const agenda = await agendaApi.range(from, to < last ? to : last);
    for (const id of missing) found[id] = outlook(agenda, id).next;
  }
  return found;
}

/**
 * El primer turno que se puede reservar en cada box: { [id]: turno }. Sale de las próximas dos semanas (upcoming) y, si
 * alguno no tiene lugar, se sigue buscando hasta el último día que se puede reservar. null: no hay; undefined: todavía no
 * se sabe, o no se pudo averiguar.
 */
export function useNextFree(upcoming, ids) {
  const { data: settings } = useSettings();
  const last = settings && addDays(startOfWeek(today()), (settings.bookingWeeksAhead ?? 8) * 7 + 6);
  const soon = ids.map((id) => outlook(upcoming.data, id)?.next);
  const full = upcoming.data ? ids.filter((_, i) => !soon[i]) : [];
  const later = useQuery({
    queryKey: [...AGENDA_KEY, 'later', full.join(), today(), last],
    queryFn: () => findLater(full, last),
    enabled: full.length > 0 && Boolean(last),
    refetchInterval: 5 * 60_000,
  });
  return Object.fromEntries(
    ids.map((id, i) => [
      id,
      soon[i] ?? (later.data && full.includes(id) ? (later.data[id] ?? null) : undefined),
    ]),
  );
}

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
    // También si falla: puede haberse liberado recién. Sin esperarlo: mientras tanto la ventana no se puede cerrar.
    onSettled: () => void qc.invalidateQueries({ queryKey: AGENDA_KEY }),
  });
}
