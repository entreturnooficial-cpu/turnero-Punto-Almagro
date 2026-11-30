import { Link } from 'react-router';
import { ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { PrivacyText } from '../components/PrivacyNotice.jsx';
import { usePrivacy } from '../hooks/usePrivacy.js';

/** El aviso de datos personales, para leerlo sin entrar (Ley 25.326). */
export function PrivacyPage() {
  useTitle('Aviso de datos personales');
  const privacy = usePrivacy();
  return (
    <div className="stack">
      <h2>Aviso de datos personales</h2>
      {privacy.isPending && <Spinner label="Cargando el aviso…" />}
      {privacy.error && <ErrorState error={privacy.error} onRetry={privacy.refetch} />}
      {privacy.data && (
        <>
          <PrivacyText text={privacy.data.text} />
          <p className="small muted">Versión {privacy.data.version}.</p>
        </>
      )}
      <Link className="link-btn" to="/ingresar">
        Volver
      </Link>
    </div>
  );
}
