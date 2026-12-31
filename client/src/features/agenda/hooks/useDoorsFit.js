import { useLayoutEffect } from 'react';

/** Lo que tiene que medir lo mismo en todas las puertas, para que las placas queden parejas. */
const EVEN = [
  '.door-next strong',
  '.door-note',
  '.door-week p',
  '.door-desc',
  '.plate-offer p + p strong',
  '.plate-gear',
];

const px = (value) => parseFloat(value) || 0;

/** Cuánto necesita una puerta para que entre todo, con la letra que tenga la persona. */
function needOf(content) {
  const { paddingTop, paddingBottom, rowGap } = getComputedStyle(content);
  const inside = [...content.querySelectorAll('.door-words, .door-plate')];
  return inside.reduce((sum, x) => sum + x.offsetHeight, px(paddingTop) + px(paddingBottom) + px(rowGap));
}

/**
 * Empareja las placas de la portada y anota en ref cuánto mide el cartel de arriba (--title) y cuánto necesita la
 * puerta más llena (--need): con una pantalla baja, una letra grande o un nombre largo, la portada crece en vez de
 * cortarse. text: lo que dicen; si cambia, se mide de nuevo. Se lee todo junto y se escribe todo junto.
 */
export function useDoorsFit(ref, text) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !window.ResizeObserver) return undefined;
    let width;
    const fit = () => {
      width = el.offsetWidth;
      const groups = EVEN.map((selector) => [...el.querySelectorAll(selector)]);
      for (const x of groups.flat()) x.style.minHeight = '';
      const tallest = groups.map((group) => Math.max(0, ...group.map((x) => x.offsetHeight)));
      const title = el.querySelector('.doors-title').offsetHeight;
      groups.forEach((group, i) => {
        for (const x of group) x.style.minHeight = `${tallest[i]}px`;
      });
      el.style.setProperty('--title', `${title}px`);
      const need = Math.max(...[...el.querySelectorAll('.door-content')].map(needOf));
      el.style.setProperty('--need', `${Math.ceil(need)}px`);
    };
    fit();
    // Lo que cambia los renglones es el ancho.
    const observer = new ResizeObserver(() => el.offsetWidth !== width && fit());
    observer.observe(el);
    // Y la letra: hasta que llega la del sitio, mide otra cosa.
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [ref, text]);
}
