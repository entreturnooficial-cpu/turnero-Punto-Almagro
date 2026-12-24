import { useEffect, useRef } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { PageLoader } from '../../../shared/ui/feedback.jsx';
import { useEnterWithPass } from '../../auth/index.js';

/** Llega acá recién anotado o desde «Iniciar sesión» de Entreturno, con un pase después del #: entra sin escribir la contraseña otra vez. */
export function EnterPage({ homeFor }) {
  const { hash } = useLocation();
  const enter = useEnterWithPass();
  const { mutate } = enter;
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    window.history.replaceState(null, '', window.location.pathname); // que el pase no quede en el historial
    mutate(hash.slice(1));
  }, [hash, mutate]);

  if (enter.isSuccess) return <Navigate to={homeFor(enter.data)} replace />;
  if (!enter.isError) return <PageLoader />;
  return (
    <main className="container">
      <div className="waiting">
        <h1>Este link venció</h1>
        <p className="muted">Entrá con tu mail y tu contraseña.</p>
        <Link className="btn btn-primary" to="/ingresar">
          Ingresar
        </Link>
      </div>
    </main>
  );
}
