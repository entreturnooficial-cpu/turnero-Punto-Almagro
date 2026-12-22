/**
 * Modo claro u oscuro. Lo que se elige con el interruptor de sol y luna queda guardado en este
 * navegador; si nunca se eligió, la página sigue al celular o la compu.
 * index.html lo aplica antes de dibujar la página (así no parpadea al abrirla): la clave y los
 * valores de allá tienen que ser los mismos de acá.
 */
export const THEME_KEY = 'onzari-tema';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Lo elegido con el interruptor: 'dark', 'light' o null si nunca se eligió. */
export function storedTheme() {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    return theme === 'dark' || theme === 'light' ? theme : null;
  } catch {
    return null;
  }
}

export function systemTheme() {
  return window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light';
}

/** El modo que se ve ahora. */
export function currentTheme() {
  return storedTheme() ?? systemTheme();
}

/** Pone el modo en la página (null: el del celular o la compu). Todos los colores cambian juntos. */
export function applyTheme(theme) {
  const root = document.documentElement;
  // Sin esto, cada botón se funde al color nuevo a su ritmo y el resto cambia de golpe.
  root.classList.add('theme-switching');
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  window.getComputedStyle(root).getPropertyValue('color');
  const later = window.requestAnimationFrame ?? ((fn) => setTimeout(fn, 16));
  later(() => later(() => root.classList.remove('theme-switching')));
}

/** Elige un modo y lo guarda para la próxima vez. */
export function chooseTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* sin almacenamiento: vale hasta que se cierre la página */
  }
  applyTheme(theme);
}

/** Avisa si cambia el modo del celular o la compu (cuando no se eligió) o si se eligió en otra pestaña. */
export function watchTheme(onChange) {
  const media = window.matchMedia?.(DARK_QUERY);
  const onSystem = () => {
    if (!storedTheme()) onChange(systemTheme());
  };
  const onStorage = (event) => {
    if (event.key !== THEME_KEY) return;
    applyTheme(storedTheme());
    onChange(currentTheme());
  };
  media?.addEventListener?.('change', onSystem);
  window.addEventListener('storage', onStorage);
  return () => {
    media?.removeEventListener?.('change', onSystem);
    window.removeEventListener('storage', onStorage);
  };
}
