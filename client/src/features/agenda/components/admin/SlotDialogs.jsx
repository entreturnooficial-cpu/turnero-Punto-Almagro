import { Modal } from '../../../../shared/ui/Modal.jsx';
import { Icon } from '../../../../shared/ui/Icon.jsx';
import { FormError } from '../../../../shared/ui/feedback.jsx';
import { fmtDate, hoursLabel, money, range } from '../../../../shared/utils/format.js';
import { priceForBox, quote } from '../../../settings/index.js';

/** Horario libre: reservar para alguien, usarlo ella o quitar la publicación (si es un horario extra). */
export function FreeSlotDialog({ slot, onClose, onBook, onBlock, onRemoveWindow, busy, error }) {
  return (
    <Modal
      open
      title={`${slot.box.name} · ${range(slot.start, slot.end)}`}
      onClose={onClose}
      busy={busy}
      autoFocus={false}
    >
      <p>
        {fmtDate(slot.date)} · Libre{slot.windowId ? ' (horario extra publicado por vos)' : ''}. ¿Qué querés
        hacer?
      </p>
      <div className="action-list">
        <button type="button" className="action-item" onClick={onBook} disabled={busy}>
          <Icon name="users" size={22} />
          <span>
            <strong>Reservar para un profesional</strong>
            <small>Por ejemplo, alguien que te pagó en efectivo o te escribió</small>
          </span>
        </button>
        <button type="button" className="action-item" onClick={onBlock} disabled={busy}>
          <Icon name="lock" size={22} />
          <span>
            <strong>Lo uso yo</strong>
            <small>Para los profesionales figura como &quot;Ocupado&quot;</small>
          </span>
        </button>
        {slot.windowId && (
          <button type="button" className="action-item" onClick={onRemoveWindow} disabled={busy}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="refresh" size={22} />}
            <span>
              <strong>Quitar publicación</strong>
              <small>Este horario extra deja de ofrecerse</small>
            </span>
          </button>
        )}
      </div>
      <FormError>{error}</FormError>
    </Modal>
  );
}

/** Uso propio: ver la nota y liberar el horario. */
export function BlockDetailDialog({ slot, onClose, onRelease, busy, error }) {
  return (
    <Modal
      open
      title={`Uso propio · ${slot.box.name}`}
      onClose={onClose}
      busy={busy}
      autoFocus={false}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cerrar
          </button>
          {slot.recurring ? (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onRelease('all')}
                disabled={busy}
              >
                Quitar todas las semanas
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onRelease('day')}
                disabled={busy}
              >
                {busy && <span className="spinner" aria-hidden="true" />}
                Liberar solo este día
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onRelease('all')}
              disabled={busy}
            >
              {busy && <span className="spinner" aria-hidden="true" />}
              Liberar horario
            </button>
          )}
        </>
      }
    >
      <p>
        {fmtDate(slot.date)} · {range(slot.start, slot.end)}
      </p>
      {slot.note && <p className="muted">{slot.note}</p>}
      {slot.recurring && <p className="small">Se repite todas las semanas.</p>}
      <p className="muted small">Para los profesionales figura como &quot;Ocupado&quot;.</p>
      <FormError>{error}</FormError>
    </Modal>
  );
}

/**
 * Después de bloquear: los ratos que quedaron libres ese día, para publicarlos.
 * published = ids ("inicio-fin") de los que ya se publicaron desde acá.
 */
export function GapsDialog({ box, date, gaps, settings, published, onPublish, onClose, busy }) {
  return (
    <Modal
      open
      title="Horario bloqueado"
      onClose={onClose}
      autoFocus={false}
      footer={
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {published.length ? 'Listo' : 'Ahora no'}
        </button>
      }
    >
      <p>
        Te quedaron estos ratos libres en <strong>{box.name}</strong> el {fmtDate(date)}. ¿Querés publicarlos
        para que alguien los pueda reservar?
      </p>
      <div className="gap-list">
        {gaps.map((g) => {
          const key = `${g.start}-${g.end}`;
          const price = quote(settings, g.start, g.end, {
            pricePerHour: priceForBox(box, settings.pricePerHour),
          }).total;
          return (
            <div key={key} className="gap-row">
              <span>
                {range(g.start, g.end)} · {hoursLabel(g.end - g.start)} · {money(price)}
              </span>
              {published.includes(key) ? (
                <span className="badge ok">Publicado</span>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onPublish(g)}
                  disabled={busy}
                >
                  Publicar
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
