import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { DAYS_SHORT, minToStr, money } from '../../../shared/utils/format.js';
import { paint } from '../../../shared/site/theme.js';
import { DOMAIN } from '../address.js';
import { readBrought } from '../brought.js';
import { Hero } from '../../auth/components/Hero.jsx';
import '../../auth/styles/auth.css';
import '../styles/signup.css';

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const PAYS = {
  sena: (s) => `Reservan con una seña del ${s.depositPct}%`,
  total: () => 'Pagan todo al reservar',
  elige: (s) => `Reservan con seña del ${s.depositPct}% o pagando todo`,
};

/** Cómo va a quedar, a la vista mientras elige la contraseña: para que sepa que lo que armó no se perdió. */
function YourPage({ business, slug, setup }) {
  const { boxes, machines = [], settings: s, subtitle } = setup;
  const days = WEEK.filter((d) => s.openDays?.includes(d)).map((d) => DAYS_SHORT[d].toLowerCase());
  return (
    <>
      <p className="alta-antes">Así arranca tu página</p>
      <h1>{business}</h1>
      <p className="hero-sub">{subtitle}</p>
      <div className="hero-preview alta-resumen">
        <strong className="alta-url">
          {slug}.{DOMAIN}
        </strong>
        <ul>
          {boxes.slice(0, 6).map((b, i) => (
            <li key={i}>
              <span>{b.name}</span>
              <span>{money(b.pricePerHour)} la hora</span>
            </li>
          ))}
        </ul>
        <p>
          {boxes.length > 6 && `Y ${boxes.length - 6} boxes más. `}
          Turnos de {s.slotHours} h, {days.join(', ')}, de {minToStr(s.openMin)} a {minToStr(s.closeMin)}.{' '}
          {PAYS[s.payChoice]?.(s)}.
          {machines.length > 0 &&
            ` ${machines.length} ${machines.length === 1 ? 'máquina' : 'máquinas'} para alquilar.`}
        </p>
      </div>
    </>
  );
}

function WhatYouGet() {
  return (
    <>
      <h1>Alquilá tus boxes sin perseguir a nadie.</h1>
      <p className="hero-sub">
        Tus colegas ven qué está libre, reservan y pagan solos. Vos cargás tus boxes, tus precios y tus
        horarios, y la página queda en tu propia dirección.
      </p>
    </>
  );
}

/** Marco de «Crear cuenta» e «Iniciar sesión». No es de ningún consultorio: es de Entreturno. */
export function SignupLayout() {
  const { hash } = useLocation();
  const [brought] = useState(() => readBrought(hash));
  const [slug, setSlug] = useState(brought?.slug ?? '');

  useEffect(() => {
    if (brought?.setup.theme) paint(brought.setup.theme);
    return () => paint();
  }, [brought]);

  return (
    <div className="auth">
      <Hero photo={brought?.setup.cover} name={brought?.business}>
        <a className="alta-marca" href="https://entreturno.com.ar/alquiler">
          Entreturno
        </a>
        {brought ? <YourPage {...brought} slug={slug} /> : <WhatYouGet />}
      </Hero>
      <main className="auth-panel">
        <div className="auth-card">
          <nav className="alta-solapas" aria-label="Crear cuenta o iniciar sesión">
            <NavLink to="/alta" end>
              Crear cuenta
            </NavLink>
            <NavLink to="/alta/entrar">Iniciar sesión</NavLink>
          </nav>
          <Outlet context={{ brought, slug, setSlug }} />
        </div>
      </main>
    </div>
  );
}
