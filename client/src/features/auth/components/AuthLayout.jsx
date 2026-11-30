import { Outlet } from 'react-router';
import { Brand } from '../../../shared/ui/Brand.jsx';
import '../styles/auth.css';

/** Vista previa de la agenda: tres columnas con turnos, como se ve adentro. */
function HeroPreview() {
  const col = (blocks) => (
    <div className="hp-col">
      {blocks.map(([kind, top, height, label]) => (
        <span
          key={`${kind}-${top}`}
          className={`hp-b ${kind}`}
          style={{ top: `${top}%`, height: `${height}%` }}
        >
          {label}
        </span>
      ))}
    </div>
  );
  return (
    <div className="hero-preview" aria-hidden="true">
      <div className="hp-head">
        <span>Box 1</span>
        <span>Box 2</span>
        <span>Box 3</span>
      </div>
      <div className="hp-grid">
        {col([
          ['busy', 1, 31, 'Ocupado'],
          ['free', 34, 31, '$40.000'],
          ['free', 67, 31, '$40.000'],
        ])}
        {col([
          ['free', 1, 31, '$40.000'],
          ['mine', 34, 31, 'Tu turno'],
          ['busy', 67, 31, 'Ocupado'],
        ])}
        {col([
          ['free', 1, 31, '$40.000'],
          ['free', 34, 15, 'Extra'],
          ['busy', 67, 31, 'Ocupado'],
        ])}
      </div>
    </div>
  );
}

/** Pantallas de acceso: presentación a la izquierda (arriba en el celular) y el formulario. */
export function AuthLayout() {
  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="auth-hero-inner">
          <Brand />
          <h1>Tu box en el consultorio, reservado en tres toques.</h1>
          <p className="hero-sub">
            3 boxes equipados. Ves solo los horarios libres, pagás online y te llega la confirmación por mail.
          </p>
          <HeroPreview />
        </div>
      </section>
      <main className="auth-panel">
        <div className="auth-card">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
