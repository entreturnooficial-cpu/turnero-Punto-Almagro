import { useEffect, useState } from 'react';
import { useSwipe } from '../../../shared/hooks/useSwipe.js';

const EACH = 6000; // cuánto se queda cada foto

/** Las fotos del lugar. Pasan solas hasta que se elige una, en la tira de abajo o con el dedo. */
function PlacePhotos({ photos }) {
  const [picked, setAt] = useState(0);
  const [chosen, setChosen] = useState(false);
  const [paused, setPaused] = useState(false); // con el mouse o el teclado encima
  const count = photos.length;
  const at = Math.min(picked, count - 1); // pueden sacar una mientras se mira
  const show = (i) => {
    setChosen(true);
    setAt((i + count) % count);
  };
  const swipe = useSwipe((step) => show(at + step));

  useEffect(() => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (count < 2 || chosen || paused || still) return undefined;
    const next = setTimeout(() => setAt((at + 1) % count), EACH);
    return () => clearTimeout(next);
  }, [at, count, chosen, paused]);

  return (
    <div
      className="place"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="place-stage" {...swipe}>
        {photos.map((p, i) => (
          <img
            key={p.id}
            className={i === at ? 'on' : ''}
            src={p.src}
            alt={i === at ? p.alt : ''}
            fetchPriority={i === 0 ? 'high' : 'low'}
          />
        ))}
        {photos[at].title && <p className="place-title">{photos[at].title}</p>}
      </div>
      {count > 1 && (
        <ul className="place-strip" aria-label="Fotos del lugar">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                aria-label={`Foto ${i + 1}${p.title && `: ${p.title}`}`}
                aria-current={i === at}
                onClick={() => show(i)}
              >
                <img src={p.src} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * El lado izquierdo de las pantallas de entrada (arriba, en el celular): la presentación y, si la administradora subió
 * fotos del lugar, las fotos arriba, sin nada encima.
 */
export function Hero({ photos = [], children }) {
  if (!photos.length) {
    return (
      <section className="auth-hero">
        <div className="auth-hero-inner">{children}</div>
      </section>
    );
  }
  return (
    <section className="auth-hero con-fotos">
      <PlacePhotos photos={photos} />
      <div className="hero-band">{children}</div>
    </section>
  );
}
