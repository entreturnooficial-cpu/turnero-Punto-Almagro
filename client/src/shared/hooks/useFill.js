import { useLayoutEffect } from 'react';

/** Anota en --free cuánto queda de pantalla desde donde empieza ref hasta abajo, para algo que la ocupa entera. */
export function useFill(ref) {
  useLayoutEffect(() => {
    const el = ref.current;
    const app = document.getElementById('app');
    if (!el || !app || !window.ResizeObserver) return undefined;
    const fit = () => {
      const top = el.getBoundingClientRect().top - app.getBoundingClientRect().top + app.scrollTop;
      el.style.setProperty('--free', `${Math.round(app.clientHeight - top)}px`);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(app);
    // Lo que va arriba también la corre: la barra de «Verla como profesional» crece cuando llegan los precios.
    for (let x = el.closest('main')?.previousElementSibling; x; x = x.previousElementSibling)
      observer.observe(x);
    return () => observer.disconnect();
  }, [ref]);
}
