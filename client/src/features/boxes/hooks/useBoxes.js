import { useQuery } from '@tanstack/react-query';
import { boxesApi } from '../api/boxes.api.js';

export const BOXES_KEY = ['boxes'];

/** Boxes activos, en el orden de la agenda. options: las de react-query, para cambiar cuándo se vuelven a pedir. */
export function useBoxes(options) {
  return useQuery({ queryKey: BOXES_KEY, queryFn: boxesApi.list, staleTime: 5 * 60_000, ...options });
}

/**
 * Color de cada box (--box1, --box2, --box3 de los tokens), según su lugar en la lista. Un box suelto trae anotado el
 * suyo (place), para no cambiar de color cuando se lo mira solo.
 * Devuelve el estilo para pasarle a un elemento: style={boxStyle(boxes, id)}.
 */
export function boxStyle(boxes, boxId) {
  const at = (boxes ?? []).findIndex((b) => b.id === boxId);
  const i = boxes?.[at]?.place ?? Math.max(0, at);
  return { '--box': `var(--box${(i % 3) + 1})` };
}
