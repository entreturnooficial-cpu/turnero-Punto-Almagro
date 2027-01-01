import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';

/**
 * El «atrás» del celular con una ventana abierta: en vez de irse de la página (y perder lo elegido), hace onBack. No suma
 * pasos al historial: el que se pide se frena. active: si hay algo para volver atrás.
 */
export function useBackButton(onBack, active = true) {
  const blocker = useBlocker(({ historyAction }) => active && historyAction === 'POP');
  const handled = useRef(null);
  useEffect(() => {
    if (blocker.state !== 'blocked' || handled.current === blocker) return;
    handled.current = blocker; // una vez por cada «atrás», aunque se dibuje de nuevo antes de soltarlo
    blocker.reset();
    onBack();
  }, [blocker, onBack]);
}
