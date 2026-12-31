import { useMemo } from 'react';
import { useParams } from 'react-router';
import { useBoxes } from '../../boxes/index.js';
import { onlyBox } from '../utils/one-box.js';

/** En la dirección, «los dos juntos» (la agenda de la administradora con todos los boxes). */
export const ALL = 'todos';

/** Los boxes que se alquilan, de lo que llegue primero. failed: no se pudo saber por ningún lado. */
export function useActiveBoxes(query) {
  const list = useBoxes();
  const boxes = query.data?.boxes ?? list.data?.filter((b) => b.active !== false);
  const error = query.error ?? list.error;
  const failed =
    !boxes && !list.isPending && !query.isPending && error
      ? {
          error,
          onRetry: () => {
            query.refetch();
            list.refetch();
          },
        }
      : null;
  return { boxes, failed };
}

/**
 * El box que se está mirando (/agenda/:boxId) y su agenda. Viniendo de la portada ya se sabe cuál es antes de que
 * llegue la agenda (query): por eso sale también de la lista de boxes. missing: ya no está, o está desactivado.
 * failed: no se pudo saber. together: también se pueden ver todos juntos (all).
 */
export function useBoxHere(query, { together = false } = {}) {
  const { boxId } = useParams();
  const agenda = query.data;
  const { boxes, failed } = useActiveBoxes(query);
  const all = together && boxId === ALL;
  const mine = useMemo(() => (all ? agenda : onlyBox(agenda, boxId)), [agenda, all, boxId]);
  const box = all ? null : boxes?.find((b) => b.id === boxId);
  return { boxId, all, boxes, box, agenda: mine, missing: Boolean(boxes) && !all && !box, failed };
}
