import { Modal } from '../../../shared/ui/Modal.jsx';
import { ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { usePrivacy } from '../hooks/usePrivacy.js';

/** El texto del aviso, un párrafo por línea. */
export function PrivacyText({ text }) {
  return (
    <div className="privacy-text">
      {String(text ?? '')
        .split('\n')
        .filter(Boolean)
        .map((p) => (
          <p key={p}>{p}</p>
        ))}
    </div>
  );
}

/** El aviso en una ventana (para leerlo desde "Pedir acceso" sin perder lo escrito). */
export function PrivacyDialog({ open, onClose, footer }) {
  const privacy = usePrivacy();
  return (
    <Modal
      open={open}
      stacked
      wide
      title="Aviso de datos personales"
      onClose={onClose}
      autoFocus={false}
      footer={
        footer ?? (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Entendido
          </button>
        )
      }
    >
      {privacy.isPending && <Spinner label="Cargando el aviso…" />}
      {privacy.error && <ErrorState error={privacy.error} onRetry={privacy.refetch} />}
      {privacy.data && <PrivacyText text={privacy.data.text} />}
    </Modal>
  );
}
