import { useLayoutEffect, useRef, useState } from 'react';
import { BigPhotos } from '../../../shared/ui/PhotoGallery.jsx';
import { useSwipe } from '../../../shared/hooks/useSwipe.js';
import { WholePhoto } from './WholePhoto.jsx';

const STEP = { ArrowRight: 1, ArrowLeft: -1 };

/**
 * Las fotos de un box de lado a lado, en la cabecera de su página. Se eligen en las miniaturas, con el dedo o con las
 * flechas del teclado, y se pueden ver enteras. onPick(i): cuál se está mirando.
 */
export function BoxPhotos({ photos, name, at, onPick }) {
  const [big, setBig] = useState(null);
  const row = useRef(null);
  const count = photos.length;
  const go = (step) => onPick((at + step + count) % count);
  const swipe = useSwipe(go);
  const onKeyDown = (e) => {
    if (!STEP[e.key]) return;
    e.preventDefault();
    go(STEP[e.key]);
    e.currentTarget.children[(at + STEP[e.key] + count) % count]?.focus({ preventScroll: true });
  };
  // Con muchas fotos la fila se corre de costado: la elegida queda a la vista (sin mover la página).
  useLayoutEffect(() => {
    const thumb = row.current?.children[at];
    if (thumb) row.current.scrollLeft = thumb.offsetLeft - (row.current.clientWidth - thumb.offsetWidth) / 2;
  }, [at]);

  return (
    <>
      <div className="room-view" {...(count > 1 && swipe)}>
        <div className="room-sink">
          <div className="room-drift" data-depth="9">
            {photos.map((p, i) => (
              <WholePhoto
                key={p.id}
                photo={p}
                className={i === at ? 'is-on' : ''}
                alt={i === at ? p.alt : ''}
                loading={i ? 'lazy' : 'eager'}
              />
            ))}
          </div>
        </div>
      </div>
      {count > 0 && (
        <div className="room-thumbs">
          {count > 1 && (
            <div ref={row} className="thumb-row" role="group" aria-label="Fotos" onKeyDown={onKeyDown}>
              {photos.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  className="thumb"
                  aria-label={`Foto ${i + 1} de ${count}`}
                  aria-pressed={i === at}
                  onClick={() => onPick(i)}
                >
                  <img src={p.src} alt="" />
                </button>
              ))}
            </div>
          )}
          <button type="button" className="thumb-all" onClick={() => setBig(at)}>
            {count > 1 ? 'Ver completas' : 'Ver completa'}
          </button>
        </div>
      )}
      <BigPhotos photos={photos} name={name} start={big} onSee={onPick} onClose={() => setBig(null)} />
    </>
  );
}
