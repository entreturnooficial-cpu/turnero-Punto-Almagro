import { Modal } from '../../../shared/ui/Modal.jsx';
import { api } from '../../../shared/api/client.js';
import { minToStr, money } from '../../../shared/utils/format.js';
import { priceForBox } from '../../settings/utils/pricing.js';

/**
 * Qué tiene un box y cuánto sale el turno: `agreedPrice`, si quien mira tiene un precio arreglado; si no,
 * el propio del box; si no, `pricePerHour` (el de la categoría de quien mira, o el general).
 */
export function BoxInfoDialog({ box, style, settings, pricePerHour, agreedPrice, onClose }) {
  const price = priceForBox(box, pricePerHour ?? settings?.pricePerHour, agreedPrice);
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
          {box.hasPhoto && (
            <img
              className="info-photo"
              src={api.url(`/catalog/boxes/${box.id}/photo`)}
              alt={`Foto de ${box.name}`}
            />
          )}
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
