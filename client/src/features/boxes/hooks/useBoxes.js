import { useQuery } from '@tanstack/react-query';
import { boxesApi } from '../api/boxes.api.js';

export const BOXES_KEY = ['boxes'];

/** Boxes activos, en el orden de la agenda. */
export function useBoxes() {
  return useQuery({ queryKey: BOXES_KEY, queryFn: boxesApi.list, staleTime: 5 * 60_000 });
}

/**
 * Color de cada box (--box1, --box2, --box3 de los tokens), según su lugar en la lista.
 * Devuelve el estilo para pasarle a un elemento: style={boxStyle(boxes, id)}.
 */
export function boxStyle(boxes, boxId) {
  const i = Math.max(
    0,
    (boxes ?? []).findIndex((b) => b.id === boxId),
  );
  return { '--box': `var(--box${(i % 3) + 1})` };
}
