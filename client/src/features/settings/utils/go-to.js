import { isStill } from '../../../shared/utils/motion.js';

/** Mientras la página se mueve no cuenta ningún toque: el segundo de un doble clic caería en lo que haya quedado abajo. */
function ignoreTaps(ms) {
  const ignore = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const types = ['mousedown', 'click'];
  for (const type of types) window.addEventListener(type, ignore, true);
  setTimeout(() => {
    for (const type of types) window.removeEventListener(type, ignore, true);
  }, ms);
}

/** Lleva un campo al medio de la pantalla, donde no lo tapa ninguna barra, y lo deja listo para completar. */
export function goTo(field) {
  const place = field.labels?.[0] ?? field;
  if (place.scrollIntoView) {
    place.scrollIntoView({ behavior: isStill() ? 'auto' : 'smooth', block: 'center' });
    ignoreTaps(800); // lo que tarda en llegar
  }
  field.focus({ preventScroll: true });
}
