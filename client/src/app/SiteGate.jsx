import { useEffect } from 'react';
import { paint } from '../shared/site/theme.js';
import { currentAddressFor, useSite } from '../shared/site/useSite.js';

/** Pone (o cambia) un <link rel="…"> del encabezado de la página. */
function setHeadLink(rel, href, type) {
  let link = document.head.querySelector(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    document.head.appendChild(link);
  }
  link.href = href;
  if (type) link.type = type;
}

/** Donde se crean las páginas: consultorios.entreturno.com.ar. */
const isSignupHost = () => window.location.hostname.startsWith('consultorios.');

/** «Crear cuenta» e «Iniciar sesión» no son de ningún consultorio: ahí no hay nada que averiguar. */
export const SiteGate = ({ children }) =>
  /^\/alta(\/|$)/.test(window.location.pathname) ? children : <Gate>{children}</Gate>;

/**
 * Antes de mostrar nada: de qué consultorio es esta dirección.
 *  - Si no es de ninguno, lo dice (no hay página para mostrar).
 *  - Si es una dirección que el consultorio ya no usa, sigue en la vigente.
 *  - Si el consultorio tiene su logo, la pestaña y el acceso directo del celular llevan su ícono.
 * Mientras se averigua, la página se muestra igual: no se frena por esto (la marca espera sin verse).
 */
function Gate({ children }) {
  const { site, missing } = useSite();
  const moveTo = currentAddressFor(site);

  useEffect(() => paint(site.theme), [site.theme]);

  useEffect(() => {
    if (moveTo) window.location.replace(moveTo);
  }, [moveTo]);

  useEffect(() => {
    if (!site.brand) return;
    setHeadLink('icon', `${site.brand}/favicon.png`, 'image/png');
    setHeadLink('apple-touch-icon', `${site.brand}/apple-touch-icon.png`);
  }, [site.brand]);

  if (missing && isSignupHost()) {
    window.location.replace('/alta');
    return null;
  }
  if (missing) {
    return (
      <main
        className="auth"
        style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}
      >
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1>Esta dirección no es de ningún consultorio</h1>
          <p className="muted">Revisá que esté bien escrita o pedile la dirección a tu consultorio.</p>
        </div>
      </main>
    );
  }
  if (moveTo) return null;
  return children;
}
