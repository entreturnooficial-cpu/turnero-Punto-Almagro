import { useLayoutEffect, useRef, useState } from 'react';

/*
 * El pase entre la portada y la página de un box: la puerta se abre y la foto pasa a ser la cabecera.
 *
 * Lo hace el navegador (View Transitions): compara las dos pantallas y mueve lo que tiene el mismo nombre. La foto se
 * captura entera y lo que se abre es el recorte: del hueco de la puerta al de la cabecera. Esos dos recortes se miden
 * acá y quedan en variables que usan las animaciones de styles/doors.css. Si el navegador no sabe hacerlo, cambia de
 * pantalla y cada una entra con su propia animación.
 */
const root = () => document.documentElement;

/** El hueco de una puerta en la pantalla: la caja, menos lo que le recorta clip-path. */
export function holeOf(el) {
  const box = el.getBoundingClientRect();
  const inset = getComputedStyle(el)
    .clipPath.match(/^inset\(([^)]+)\)/)?.[1]
    .split(/\s+/) ?? ['0px'];
  const [top, right = top, , left = right] = inset;
  const px = (v) => (v.endsWith('%') ? (parseFloat(v) / 100) * box.width : parseFloat(v)) || 0;
  return { top: box.top, bottom: box.bottom, left: box.left + px(left), right: box.right - px(right) };
}

/** Cómo recortar la foto entera para que se vea solo lo que entra en el hueco. */
function cropTo(image, hole) {
  const box = image.getBoundingClientRect();
  const scale = box.width / image.offsetWidth || 1;
  const side = (n) => `${Math.max(0, n / scale).toFixed(1)}px`;
  return `inset(${side(hole.top - box.top)} ${side(box.right - hole.right)} ${side(box.bottom - hole.bottom)} ${side(hole.left - box.left)})`;
}

/**
 * Un clic en medio del pase lo corta y vale igual: mientras dura, el navegador se lo da a la página entera y no a lo
 * que se ve. El segundo de un doble clic no cuenta: era para la puerta.
 */
function cutPass(e) {
  const pass = document.activeViewTransition;
  if (!pass || e.target !== root() || e.detail > 1) return;
  pass.skipTransition();
  pass.finished.then(() => document.elementFromPoint(e.clientX, e.clientY)?.closest('a, button')?.click());
}

/**
 * passing: esta pantalla es parte de un pase. Se anota cuál, según si llega o se va: 'in' (entrar a un box), 'out'
 * (volver) o 'cross' (de uno a otro). right: la puerta es la de la derecha. measure() devuelve { image, hole }.
 * Devuelve si esta pantalla llegó con un pase: entonces no hace su propia entrada.
 */
export function usePass(passing, { arriving, leaving, right = false, measure }) {
  // Tiene que haberlo anunciado la que se va: al volver atrás desde otra sección, React Router repite el último pase.
  const [arrived] = useState(() => passing && 'vt' in root().dataset);
  const foreign = useRef(passing && !arrived);
  const coming = useRef(passing); // hasta que termina el pase con el que llegó
  useLayoutEffect(() => {
    if (!passing) {
      coming.current = false;
      foreign.current = false;
      return undefined;
    }
    if (foreign.current) return undefined;
    const html = root();
    const when = coming.current ? 'to' : 'from';
    html.dataset.vt = coming.current ? arriving : leaving;
    html.dataset.vtSide = right ? 'right' : 'left';
    let here = true;
    const note = () => {
      const found = here && measure?.();
      if (!found) return;
      const { image, hole } = found;
      if (image) html.style.setProperty(`--vt-crop-${when}`, cropTo(image, hole));
      for (const side of ['left', 'right', 'bottom'])
        html.style.setProperty(`--vt-${when}-${side}`, `${hole[side]}px`);
    };
    // Al llegar, recién cuando están todas las medidas puestas (hooks/useFill.js y useDoorsFit.js corren después).
    if (coming.current) queueMicrotask(note);
    else note();
    document.addEventListener('click', cutPass);
    return () => {
      here = false;
      document.removeEventListener('click', cutPass);
      delete html.dataset.vt;
      delete html.dataset.vtSide;
    };
    // Se mide una sola vez por pase: justo antes de salir o apenas se llega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passing]);
  return arrived;
}
