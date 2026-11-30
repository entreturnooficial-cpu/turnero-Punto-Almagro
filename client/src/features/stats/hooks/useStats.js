import { useMutation, useQuery } from '@tanstack/react-query';
import { statsApi } from '../api/stats.api.js';

export const STATS_KEY = ['stats'];

/**
 * Resumen de la administradora: ingresos, ocupación, solicitudes,
 * saldos, devoluciones y próximos 7 días. Alimenta también los contadores del menú.
 */
export function useStats({ enabled = true } = {}) {
  return useQuery({ queryKey: STATS_KEY, queryFn: statsApi.summary, enabled, refetchInterval: 60_000 });
}

export function useSendReminders() {
  return useMutation({ mutationFn: statsApi.reminders });
}
