import { Outlet } from 'react-router';
import { Brand } from '../../../shared/ui/Brand.jsx';
import { coverUrl, useSite } from '../../../shared/site/useSite.js';
import { Hero } from './Hero.jsx';
import '../styles/auth.css';

/**
 * Vista previa de la agenda: tres columnas con turnos, como se ve adentro. Sin precios: cada consultorio cobra
 * distinto, y uno de ejemplo se leería como el de este.
 */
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
          ['free', 34, 31, 'Libre'],
          ['free', 67, 31, 'Libre'],
        ])}
        {col([
          ['free', 1, 31, 'Libre'],
          ['mine', 34, 31, 'Tu turno'],
          ['busy', 67, 31, 'Ocupado'],
        ])}
        {col([
          ['free', 1, 31, 'Libre'],
          ['free', 34, 15, 'Extra'],
          ['busy', 67, 31, 'Ocupado'],
        ])}
      </div>
    </div>
  );
}

/** Dónde queda y cómo contactarlo, si lo cargó. */
function Contact({ address, phone, instagram }) {
  if (!address && !phone && !instagram) return null;
  return (
    <p className="hero-contact">
      {address && <span>{address}</span>}
      {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>}
      {instagram && (
        <a
          href={`https://www.instagram.com/${encodeURIComponent(instagram)}`}
          target="_blank"
          rel="noreferrer"
        >
          @{instagram}
        </a>
      )}
    </p>
  );
}

const DEFAULT_TITLE = 'Tu box en el consultorio, reservado en tres toques.';
const DEFAULT_SUB =
  'Espacios equipados. Ves solo los horarios libres, pagás online y te llega la confirmación por mail.';

/**
 * Pantallas de acceso: presentación a la izquierda (arriba en el celular) y el formulario. Todo lo de la
 * presentación es del consultorio de esta dirección: su logo (o su marca), su lema y sus habilitaciones, que es
 * lo primero que mira una profesional que no lo conoce. Mientras no se sabe de cuál es, ocupa su lugar sin verse.
 */
export function AuthLayout() {
  const { site, loading } = useSite();
  return (
    <div className="auth">
      <Hero photo={coverUrl(site)} name={site.name} hidden={loading}>
        {site.brand ? (
          <img
            className="auth-logo"
            src={`${site.brand}/logo.png`}
            alt={[site.name, site.subtitle].filter(Boolean).join(' · ')}
            width="112"
            height="112"
          />
        ) : (
          <Brand />
        )}
        <h1>{site.tagline || DEFAULT_TITLE}</h1>
        <p className="hero-sub">
          {site.accreditation ? `${site.accreditation} Reservás por turnos y pagás online.` : DEFAULT_SUB}
        </p>
        <Contact {...site.contact} />
        <HeroPreview />
      </Hero>
      <main className="auth-panel">
        <div className="auth-card">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
