import { useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useConfirmEmail } from '../hooks/useSession.js';
import { Spinner } from '../../../shared/ui/feedback.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** El link del mail para confirmar la cuenta: la confirma una sola vez y deja entrar. */
export function ConfirmEmailPage({ homeFor }) {
  useTitle('Confirmar el mail');
  const [params] = useSearchParams();
  const token = params.get('token');
  const confirm = useConfirmEmail();
  const navigate = useNavigate();
  const started = useRef(false);

  const go = () => confirm.mutate(token, { onSuccess: (user) => navigate(homeFor(user), { replace: true }) });
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    go();
  });

  if (!token || confirm.isError) {
    const { code, status, message = 'El link está incompleto.' } = confirm.error ?? {};
    const noAnswer = code === 'NETWORK' || status >= 500; // el link puede estar bien
    return (
      <div className="stack center-text">
        <h2>
          {code === 'ALREADY_CONFIRMED' ? '¡Listo!' : noAnswer ? 'No se pudo confirmar' : 'El link no sirve'}
        </h2>
        <p>{message}</p>
        {noAnswer ? (
          <button type="button" className="btn btn-primary btn-block btn-lg" onClick={go}>
            Probar de nuevo
          </button>
        ) : (
          <Link className="btn btn-primary btn-block btn-lg" to="/ingresar">
            Ir a Ingresar
          </Link>
        )}
      </div>
    );
  }
  return (
    <div className="stack center-text">
      <h2>Confirmando tu mail…</h2>
      <Spinner label="Confirmando" />
    </div>
  );
}
