import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { Modal } from './Modal.jsx';
import './photo-gallery.css';

const STEP = { ArrowRight: 1, ArrowLeft: -1 };

/**
 * Las fotos en fila, de a una: se pasan con el dedo o con las flechas (en grande, también las del teclado).
 * onOpen(i): tocaron la foto i. onSee(i): se está mirando esa.
 */
function Slides({ photos, start = 0, onOpen, onSee }) {
  const row = useRef(null);
  const [at, setAt] = useState(start);
  // En grande, arranca en la foto que tocaron.
  useLayoutEffect(() => {
    row.current.scrollLeft = row.current.clientWidth * start;
  }, [start]);
  const go = (i) => {
    if (!photos[i]) return;
    setAt(i);
    row.current.scrollTo?.({ left: row.current.clientWidth * i, behavior: 'smooth' });
  };
  const onScroll = ({ currentTarget: el }) =>
    el.clientWidth && setAt(Math.round(el.scrollLeft / el.clientWidth));

  useEffect(() => onSee?.(at), [at, onSee]);
  const big = !onOpen;
  useEffect(() => {
    if (!big) return undefined;
    const onKey = (e) => {
      if (!STEP[e.key]) return;
      e.preventDefault();
      go(at + STEP[e.key]);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <div className="photos">
      <div className="photos-row" ref={row} onScroll={onScroll}>
        {photos.map((p, i) =>
          onOpen ? (
            <button key={p.id} type="button" title="Ver en grande" onClick={() => onOpen(i)}>
              <img src={p.src} alt={p.alt} loading="lazy" />
            </button>
          ) : (
            <img key={p.id} src={p.src} alt={p.alt} />
          ),
        )}
      </div>
      {photos.length > 1 && (
        <>
          <button
            type="button"
            className="photos-arrow prev"
            aria-label="Foto anterior"
            aria-disabled={at === 0}
            onClick={() => go(at - 1)}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            className="photos-arrow next"
            aria-label="Foto siguiente"
            aria-disabled={at === photos.length - 1}
            onClick={() => go(at + 1)}
          >
            <Icon name="right" />
          </button>
          <span className="photos-count">
            {at + 1} de {photos.length}
          </span>
        </>
      )}
    </div>
  );
}

/** Todas las fotos enteras y en grande, desde la que se pida (start; null: cerrado). onSee(i): cuál se está mirando. */
export function BigPhotos({ photos, name, start, onSee, onClose }) {
  return (
    <Modal
      open={start !== null}
      title={name}
      onClose={onClose}
      className="photos-big"
      autoFocus={false}
      wide
      stacked
    >
      <Slides photos={photos} start={start} onSee={onSee} />
    </Modal>
  );
}

/** Las fotos de un box o una máquina (utils/photos.js). Tocando una se ven enteras y en grande. */
export function PhotoGallery({ photos, name }) {
  const [big, setBig] = useState(null); // en grande, desde esa foto
  if (!photos.length) return null;
  return (
    <>
      <Slides photos={photos} onOpen={setBig} />
      <BigPhotos photos={photos} name={name} start={big} onClose={() => setBig(null)} />
    </>
  );
}
