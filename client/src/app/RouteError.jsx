import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { EmptyState } from '../shared/ui/feedback.jsx';
import { NotFound } from './pages.jsx';

/**
 * Si una pantalla se rompe, en vez de la página de error de React Router se muestra un aviso
 * con la opción de recargar o volver al inicio.
 */
export function RouteError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="container">
      <EmptyState
        icon="alert"
        action={
          <div className="waiting-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Volver a cargar
            </button>
            <Link className="btn btn-ghost" to="/">
              Ir al inicio
            </Link>
          </div>
        }
      >
        Algo salió mal al mostrar esta pantalla. Probá volver a cargarla.
      </EmptyState>
    </main>
  );
}
