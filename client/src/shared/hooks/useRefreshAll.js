import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Lo que no se vuelve a pedir: la sesión, y lo que cada cartel pregunta de nuevo al abrirse (la consulta a ARCA de
 * «Revisar con ARCA» y cuánto vuelve al quitar una máquina). Repetirlo cuando se acaba de resolver pregunta por algo
 * que ya no está.
 */
const KEEP = ['session', 'invoice-review', 'machine-refund'];

/**
 * Vuelve a pedir todo lo cacheado menos lo de arriba. Las acciones de la administradora tocan varias
 * pantallas a la vez (agenda, pagos, resumen, contadores), así que después de cada una se refresca todo.
 */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ predicate: (q) => !KEEP.includes(q.queryKey[0]) }), [qc]);
}
