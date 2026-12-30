import { useRef } from 'react';

/** Deslizar con el dedo: onShift recibe 1 (al siguiente) o -1 (al anterior). Devuelve lo que va en el elemento. */
export function useSwipe(onShift) {
  const touch = useRef(null);
  return {
    onTouchStart: (e) => {
      touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    onTouchEnd: (e) => {
      if (!touch.current) return;
      const dx = e.changedTouches[0].clientX - touch.current.x;
      const dy = e.changedTouches[0].clientY - touch.current.y;
      touch.current = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) onShift(dx < 0 ? 1 : -1);
    },
  };
}
