import { Modal } from '../../../shared/ui/Modal.jsx';
import { PhotoGallery } from '../../../shared/ui/PhotoGallery.jsx';
import { photosOf } from '../../../shared/utils/photos.js';
import { minToStr, money } from '../../../shared/utils/format.js';
import { priceForBox } from '../../settings/utils/pricing.js';

/**
 * Qué tiene un box y cuánto sale el turno. Lo ve la administradora: es el precio del box, sin arreglos.
 */
export function BoxInfoDialog({ box, style, settings, onClose }) {
  const price = priceForBox(box, settings?.pricePerHour);
  return (
    <Modal
      open={Boolean(box)}
      onClose={onClose}
      title={
        <>
          <i className="box-dot" style={style} />
          {box?.name}
        </>
      }
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Listo
        </button>
      }
    >
      {box && (
        <>
          <PhotoGallery photos={photosOf('boxes', box)} name={box.name} />
          {box.ideal && <p className="lead">Ideal para {box.ideal}.</p>}
          {box.desc && <p className="lead">{box.desc}</p>}
          {settings && (
            <dl className="details">
              <dt>Turno</dt>
              <dd>
                {settings.slotHours} horas · {money(price * settings.slotHours)}
              </dd>
              <dt>Valor hora</dt>
              <dd>{money(price)}</dd>
              <dt>Horario</dt>
              <dd>
                {minToStr(settings.openMin)} a {minToStr(settings.closeMin)} h
              </dd>
            </dl>
          )}
        </>
      )}
    </Modal>
  );
}
