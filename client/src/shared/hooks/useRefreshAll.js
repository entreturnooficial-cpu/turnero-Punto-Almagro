import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Vuelve a pedir todo lo cacheado menos la sesión. Las acciones de la administradora tocan varias
 * pantallas a la vez (agenda, pagos, resumen, contadores), así que después de cada una se refresca todo.
 */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' }), [qc]);
}
