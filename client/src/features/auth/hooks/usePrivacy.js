import { useQuery } from '@tanstack/react-query';
import { authApi } from '../api/auth.api.js';

export const PRIVACY_KEY = ['privacy'];

/** El aviso de datos personales vigente (se lee sin cuenta). */
export function usePrivacy() {
  return useQuery({ queryKey: PRIVACY_KEY, queryFn: authApi.privacy, staleTime: 5 * 60_000 });
}
