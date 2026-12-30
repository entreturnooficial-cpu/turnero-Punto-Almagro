import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { Modal } from './Modal.jsx';
import './photo-gallery.css';

/** Las fotos en fila, de a una: se pasan con el dedo o con las flechas. onOpen(i): tocaron la foto i. */
function Slides({ photos, start = 0, onOpen }) {
  const row = useRef(null);
  const [at, setAt] = useState(start);
  // En grande, arranca en la foto que tocaron.
  useLayoutEffect(() => {
    row.current.scrollLeft = row.current.clientWidth * start;
  }, [start]);
  const go = (i) => {
    setAt(i);
    row.current.scrollTo?.({ left: row.current.clientWidth * i, behavior: 'smooth' });
  };
  const onScroll = ({ currentTarget: el }) =>
    el.clientWidth && setAt(Math.round(el.scrollLeft / el.clientWidth));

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
            disabled={at === 0}
            onClick={() => go(at - 1)}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            className="photos-arrow next"
            aria-label="Foto siguiente"
            disabled={at === photos.length - 1}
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

/** Las fotos de un box o una máquina (utils/photos.js). Tocando una se ven enteras y en grande. */
export function PhotoGallery({ photos, name }) {
  const [big, setBig] = useState(null); // en grande, desde esa foto
  if (!photos.length) return null;
  return (
    <>
      <Slides photos={photos} onOpen={setBig} />
      <Modal
        open={big !== null}
        title={name}
        onClose={() => setBig(null)}
        className="photos-big"
        autoFocus={false}
        wide
        stacked
      >
        <Slides photos={photos} start={big} />
      </Modal>
    </>
  );
}
