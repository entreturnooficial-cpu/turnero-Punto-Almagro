import { Modal } from '../../../shared/ui/Modal.jsx';
import { policyLines, termsList } from '../../settings/index.js';

/** Términos y política de cancelación, encima de la reserva sin cerrarla. */
export function TermsDialog({ open, settings, onClose }) {
  return (
    <Modal
      open={open}
      stacked
      title="Términos y condiciones"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Entendido
        </button>
      }
    >
      <ol className="terms">
        {termsList(settings).map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ol>
      <h3 className="sub">Cancelaciones</h3>
      <ul className="terms">
        {policyLines(settings).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </Modal>
  );
}
