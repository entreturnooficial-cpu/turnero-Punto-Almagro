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

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    confirm.mutate(token, { onSuccess: (user) => navigate(homeFor(user), { replace: true }) });
  }, [token, confirm, navigate, homeFor]);

  if (!token || confirm.isError) {
    return (
      <div className="stack center-text">
        <h2>El link no sirve</h2>
        <p>{confirm.error?.message ?? 'El link está incompleto.'}</p>
        <Link className="btn btn-primary btn-block btn-lg" to="/ingresar">
          Ir a Ingresar
        </Link>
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
