import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDropParam } from '../../../shared/hooks/useDropParam.js';
import { isStill } from '../../../shared/utils/motion.js';

const MARKED = 2500; // cuánto queda marcado, en milisegundos

/** Dónde está cada reserva en la página (ReservationCard). */
export const turnAnchor = (id) => `turno-${id}`;

/**
 * Los avisos y los mails llevan a un turno: /mis-reservas?turno=ID. Baja hasta esa reserva y la deja marcada un momento;
 * después se saca de la dirección, para que no vuelva a saltar al recargar. Antes pide la lista de nuevo (query, la de mis
 * reservas), porque el aviso puede ser de algo que recién pasó. Devuelve { id } mientras está marcada. Si no está, no pasa nada.
 */
export function useAskedTurn({ refetch, isLoadingError }) {
  const [params] = useSearchParams();
  const drop = useDropParam();
  const turn = params.get('turno');
  const [asked, setAsked] = useState(null);

  useEffect(() => {
    // Si la lista no cargó queda el error a la vista, y se busca cuando se reintente: pedirla desde acá no terminaba nunca.
    if (!turn || isLoadingError) return undefined;
    let here = true;
    refetch({ cancelRefetch: false }).then(({ data }) => {
      if (!here || !data) return;
      setAsked({ id: turn });
      drop('turno');
    });
    return () => {
      here = false;
    };
  }, [turn, refetch, isLoadingError, drop]);

  useEffect(() => {
    if (!asked) return undefined;
    const card = document.getElementById(turnAnchor(asked.id));
    card?.scrollIntoView?.({ behavior: isStill() ? 'auto' : 'smooth', block: 'start' });
    card?.focus({ preventScroll: true });
    const off = setTimeout(() => setAsked(null), MARKED);
    return () => clearTimeout(off);
  }, [asked]);

  return asked;
}
