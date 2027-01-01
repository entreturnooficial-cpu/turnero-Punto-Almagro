import { Outlet } from 'react-router';
import { coverPhotos, logoUrl, useBranding } from '../../../shared/branding/useBranding.js';
import { ClosingSign } from '../../../shared/closing/ClosingSign.jsx';
import { isOn } from '../../../shared/closing/closing.js';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Hero } from './Hero.jsx';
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
        <span>Consultorio</span>
        <span>Gabinete</span>
        <span>Oficina</span>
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
  const branding = useBranding();
  const own = logoUrl(branding);
  const photos = coverPhotos(branding);
  return (
    <div className="auth">
      <Hero photos={photos}>
        {own ? (
          <img className="auth-logo own" src={own} alt="Punto Almagro · Consultorios y gabinetes" />
        ) : (
          <img
            className="auth-logo"
            src="/logo-punto-almagro.png"
            alt="Punto Almagro · Consultorios y gabinetes"
            width="112"
            height="112"
          />
        )}
        <div className="hero-words">
          <h1>Tu lugar para atender, cómodo y habilitado.</h1>
          <p className="hero-sub">
            Consultorios y gabinetes habilitados por el Gobierno de la Ciudad y el Ministerio de Salud.
            Reservás por turnos y pagás online.
          </p>
        </div>
        {!photos.length && <HeroPreview />}
      </Hero>
      <main className="auth-panel">
        <div className="auth-card">
          {isOn(branding.notice) && (
            <div className="closing-card">
              <ClosingSign notice={branding.notice} />
            </div>
          )}
          <Outlet />
          {branding.whatsapp && (
            <p className="auth-help">
              ¿Tenés una duda? <WhatsAppLink className="link-btn" />
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
