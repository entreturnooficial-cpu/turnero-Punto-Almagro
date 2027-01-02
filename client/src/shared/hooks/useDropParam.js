import { useCallback } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Para lo que trae un link y se hace una sola vez (?turno=, ?ver=, ?mp=). Devuelve una función que lo saca de la dirección:
 * drop('mp', 'motivo'). Con replace, así no se hace de nuevo al recargar ni con «atrás».
 */
export function useDropParam() {
  const [, setParams] = useSearchParams();
  return useCallback(
    (...names) =>
      setParams(
        (params) => {
          const next = new URLSearchParams(params);
          for (const name of names) next.delete(name);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
}
