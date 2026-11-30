import { Link } from 'react-router';
import { Brand } from '../shared/ui/Brand.jsx';
import { Icon } from '../shared/ui/Icon.jsx';
import { useTitle } from '../shared/hooks/useTitle.js';

/** Página que no existe: con la marca, para que se sepa dónde se está, y el camino de vuelta. */
export function NotFound() {
  useTitle('Página no encontrada');
  return (
    <main className="container">
      <div className="not-found-brand">
        <Brand />
      </div>
      <div className="waiting">
        <span className="waiting-icon" aria-hidden="true">
          <Icon name="info" size={34} />
        </span>
        <h1>No encontramos esta página</h1>
        <p className="muted">Puede que el link esté incompleto o que la página ya no exista.</p>
        <Link className="btn btn-primary" to="/">
          Ir al inicio
        </Link>
      </div>
    </main>
  );
}
