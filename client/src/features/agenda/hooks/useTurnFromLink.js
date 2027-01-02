import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useDropParam } from '../../../shared/hooks/useDropParam.js';

/**
 * El link de un aviso o de un mail trae el turno (?turno=): se abre una vez, con open(turno), y se saca de la dirección. Así
 * no se vuelve a abrir al recargar o al volver. ready: si falta algo para saber qué abrir, espera.
 */
export function useTurnFromLink(open, ready = true) {
  const [params] = useSearchParams();
  const drop = useDropParam();
  const turn = params.get('turno');
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (turn === null || !ready) return;
    openRef.current(turn);
    drop('turno');
  }, [turn, ready, drop]);
}
