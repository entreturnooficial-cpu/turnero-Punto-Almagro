import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { adminReservationsApi } from '../api/reservations.api.js';

/** El texto de la versión del reglamento que aceptó una reserva. */
export function TermsVersionDialog({ version, onClose }) {
  const q = useQuery({
    queryKey: ['terms', version],
    queryFn: () => adminReservationsApi.termsText(version),
  });
  return (
    <Modal open stacked title={`Reglamento · versión ${version}`} onClose={onClose} autoFocus={false}>
      {q.isPending && <Spinner label="Cargando…" />}
      {q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
      {q.data && (
        <ol className="terms">
          {q.data.text
            .split('\n')
            .filter(Boolean)
            .map((t) => (
              <li key={t}>{t}</li>
            ))}
        </ol>
      )}
    </Modal>
  );
}
