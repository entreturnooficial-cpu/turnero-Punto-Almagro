import { useQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/client.js';

/** El plan del consultorio: { state, until, daysLeft, paid, prices }. Solo la administración. */
export const usePlan = ({ enabled = true } = {}) =>
  useQuery({ queryKey: ['plan'], queryFn: () => api.get('/site/plan'), enabled, staleTime: 5 * 60_000 });
