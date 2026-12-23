import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Lo que no se vuelve a pedir: la sesión, y la consulta a ARCA del cartel «Revisar con ARCA» (se hace de nuevo cada
 * vez que se abre; repetirla cuando se acaba de resolver le pregunta por una factura que ya no está para revisar).
 */
const KEEP = ['session', 'invoice-review'];

/**
 * Vuelve a pedir todo lo cacheado menos lo de arriba. Las acciones de la administradora tocan varias
 * pantallas a la vez (agenda, pagos, resumen, contadores), así que después de cada una se refresca todo.
 */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ predicate: (q) => !KEEP.includes(q.queryKey[0]) }), [qc]);
}
