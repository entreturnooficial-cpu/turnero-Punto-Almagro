import { useEffect } from 'react';
import { watchPace } from '../utils/lens.js';
import { hasMouse, isStill } from '../utils/motion.js';

/**
 * Profundidad: adentro de ref, lo que tiene data-depth="15" se corre hasta 15 px en contra del mouse, y el reflejo de
 * cada vidrio lo sigue. Persigue al puntero, no se le pega. Sin mouse, o con menos movimiento, no hace nada; en un
 * equipo que no da abasto (utils/lens.js), vuelve a su lugar y se queda quieto.
 */
export function useDepth(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el || isStill() || !hasMouse()) return undefined;
    const goal = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };
    let frame = 0;
    const tired = () => document.documentElement.dataset.depth === 'off';
    const draw = (now) => {
      watchPace(now);
      if (tired()) goal.x = goal.y = at.x = at.y = 0;
      at.x += (goal.x - at.x) * 0.075;
      at.y += (goal.y - at.y) * 0.075;
      for (const layer of el.querySelectorAll('[data-depth]')) {
        const px = Number(layer.dataset.depth);
        layer.style.transform = `translate3d(${(-at.x * px).toFixed(2)}px, ${(-at.y * px * 0.73).toFixed(2)}px, 0)`;
      }
      const moving = Math.abs(goal.x - at.x) + Math.abs(goal.y - at.y) > 0.002;
      frame = moving ? requestAnimationFrame(draw) : 0;
    };
    const onMove = (e) => {
      if (e.pointerType !== 'mouse') return;
      if (!tired()) {
        const box = el.getBoundingClientRect();
        goal.x = ((e.clientX - box.left) / box.width) * 2 - 1;
        goal.y = ((e.clientY - box.top) / box.height) * 2 - 1;
        frame ||= requestAnimationFrame(draw);
      }
      for (const shine of el.querySelectorAll('.glass-shine i')) {
        const glass = shine.parentElement.getBoundingClientRect();
        shine.style.transform = `translate3d(${e.clientX - glass.left}px, ${e.clientY - glass.top}px, 0)`;
      }
    };
    el.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointermove', onMove);
    };
  }, [ref]);
}
