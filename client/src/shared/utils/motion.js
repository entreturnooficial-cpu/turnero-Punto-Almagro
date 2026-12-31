const asks = (query) => Boolean(window.matchMedia?.(query).matches);

/** Pidió menos movimiento (o no se puede saber, como en los tests): todo aparece quieto. */
export const isStill = () => !window.matchMedia || asks('(prefers-reduced-motion: reduce)');

/** Hay mouse: recién ahí tiene sentido lo que sigue al puntero. */
export const hasMouse = () => asks('(hover: hover) and (pointer: fine)');

/** Llama a draw(0 → 1) en cada cuadro durante ms, frenando al final. Devuelve cómo cortarlo. */
export function tween(draw, { ms = 700, delay = 0 } = {}) {
  let frame;
  const start = performance.now() + delay;
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - start) / ms));
    draw(1 - (1 - k) ** 4);
    if (k < 1) frame = requestAnimationFrame(step);
  };
  step(start - delay);
  return () => cancelAnimationFrame(frame);
}
