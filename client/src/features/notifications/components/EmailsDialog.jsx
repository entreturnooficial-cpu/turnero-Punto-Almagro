import { Modal } from '../../../shared/ui/Modal.jsx';
import { EmptyState, ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { fmtStamp } from '../../../shared/utils/format.js';
import { useEmails } from '../hooks/useNotifications.js';

/**
 * Mails que mandó el sistema, para que la administradora vea qué le llegó a cada uno.
 * Sin Resend configurado (desarrollo) no salen: quedan registrados acá.
 */
export function EmailsDialog({ onClose }) {
  const emails = useEmails({ enabled: true });
  const simulated = emails.data?.some((m) => m.provider === 'consola');
  return (
    <Modal
      open
      wide
      title="Mails enviados"
      onClose={onClose}
      autoFocus={false}
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Listo
        </button>
      }
    >
      {simulated && (
        <p className="muted small mail-note">
          Todavía no hay un servicio de mail configurado: estos mails quedan registrados acá pero no salen.
        </p>
      )}
      {emails.isPending && <Spinner label="Cargando mails…" />}
      {emails.error && <ErrorState error={emails.error} onRetry={emails.refetch} />}
      {emails.data &&
        (emails.data.length ? (
          <div className="mail-list">
            {emails.data.map((m) => (
              <details key={m.id} className="mail">
                <summary>
                  <span className="mail-to">
                    Para {m.to}
                    {m.status === 'error' && <span className="badge danger">No se pudo enviar</span>}
                  </span>
                  <strong>{m.subject}</strong>
                  <small>{fmtStamp(m.at)}</small>
                </summary>
                <pre>{m.body}</pre>
                {m.files?.length > 0 && (
                  <p className="mail-files">
                    <strong>{m.files.length === 1 ? 'Adjunto' : 'Adjuntos'}:</strong> {m.files.join(', ')}
                  </p>
                )}
              </details>
            ))}
          </div>
        ) : (
          <EmptyState icon="mail" small>
            Todavía no se mandó ningún mail.
          </EmptyState>
        ))}
    </Modal>
  );
}
