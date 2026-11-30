import { useQuery } from '@tanstack/react-query';
import { settingsApi } from '../api/settings.api.js';

export const SETTINGS_KEY = ['settings'];

/** Ajustes del consultorio: precio, horario, seña, política de cancelación, reglas y términos. */
export function useSettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: settingsApi.get, staleTime: 5 * 60_000 });
}
