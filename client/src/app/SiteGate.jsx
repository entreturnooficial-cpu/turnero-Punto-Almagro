import { useEffect } from 'react';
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

/**
 * Antes de mostrar nada: de qué consultorio es esta dirección.
 *  - Si no es de ninguno, lo dice (no hay página para mostrar).
 *  - Si es una dirección que el consultorio ya no usa, sigue en la vigente.
 *  - Si el consultorio tiene su logo, la pestaña y el acceso directo del celular llevan su ícono.
 * Mientras se averigua, la página se muestra igual: no se frena por esto (la marca espera sin verse).
 */
export function SiteGate({ children }) {
  const { site, missing } = useSite();
  const moveTo = currentAddressFor(site);

  useEffect(() => {
    if (moveTo) window.location.replace(moveTo);
  }, [moveTo]);

  useEffect(() => {
    if (!site.brand) return;
    setHeadLink('icon', `${site.brand}/favicon.png`, 'image/png');
    setHeadLink('apple-touch-icon', `${site.brand}/apple-touch-icon.png`);
  }, [site.brand]);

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
