import { useQuery } from '@tanstack/react-query';
import { adminSettingsApi, settingsApi } from '../api/settings.api.js';

export const SETTINGS_KEY = ['settings'];

/**
 * Para la página de Ajustes: se pide de nuevo al entrar, al volver a la pestaña y cada minuto, porque se puede haber
 * cambiado algo desde el celular. Lo último se recuerda media hora: si se fue a resolver un turno, al volver está todo en su
 * lugar y no aparece de a poco, corriendo lo que mira.
 */
export const FRESH = { staleTime: 0, refetchInterval: 60_000, gcTime: 30 * 60_000 };

/** Ajustes del consultorio: precio, horario, seña, política de cancelación, reglas y términos. options: de react-query. */
export function useSettings(options) {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: settingsApi.get, staleTime: 5 * 60_000, ...options });
}

/** Los feriados del próximo año y cuántas reservas hay en cada fecha (booked). */
export function useHolidays() {
  return useQuery({ queryKey: ['settings', 'holidays'], queryFn: adminSettingsApi.holidays });
}
