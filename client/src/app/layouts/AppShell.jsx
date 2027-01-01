import { useLayoutEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { WriterContext } from '../../shared/contact/writer.js';
import { Brand } from '../../shared/ui/Brand.jsx';
import { Icon } from '../../shared/ui/Icon.jsx';
import { ThemeSwitch } from '../../shared/ui/ThemeSwitch.jsx';
import { AccountMenu, useSession } from '../../features/auth/index.js';
import { useStats } from '../../features/stats/index.js';
import { NotificationBell } from '../../features/notifications/index.js';
import { navFor } from '../navigation.js';
import { ClosingStrip } from './ClosingStrip.jsx';
import { PreviewBar } from './PreviewBar.jsx';

/**
 * Cada sección se abre arriba de todo: el que se desplaza es #app, y se acuerda de dónde estaba en la anterior. Va
 * antes que la sección, así una que va derecho a su parte (un link a un día de la agenda) baja después.
 */
function ToTop() {
  useLayoutEffect(() => {
    const app = document.getElementById('app');
    if (app) app.scrollTop = 0;
  }, []);
  return null;
}

/**
 * Marco de la app logueada: barra superior con las secciones (en la compu), barra de pestañas
 * abajo (en el celular) y el contenido de la sección. Un inquilino sin aprobar no ve secciones.
 */
export function AppShell() {
  const { user } = useSession();
  const { pathname } = useLocation();
  // Contador del menú de la administradora (solicitudes de acceso nuevas).
  const stats = useStats({ enabled: user?.role === 'admin' });
  const badges = {
    pendingUsers: stats.data?.pendingUsers.length ?? 0,
  };
  // Al salir, la sesión pasa a null un instante antes de que RequireAuth redirija.
  if (!user) return null;
  const nav = navFor(user);
  const count = (item) => (item.badge && badges[item.badge] ? badges[item.badge] : 0);

  return (
    <WriterContext value={user.role === 'admin' ? null : user.name}>
      {user.preview && <PreviewBar />}
      <header className="topbar">
        <div className="topbar-inner">
          <Brand />
          <ThemeSwitch />
          {nav.length > 0 && (
            <nav className="nav" aria-label="Secciones">
              {nav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => `nav-btn${isActive ? ' active' : ''}`}
                >
                  <Icon name={item.icon} size={18} />
                  {item.label}
                  {count(item) > 0 && <span className="nav-count">{count(item)}</span>}
                </NavLink>
              ))}
            </nav>
          )}
          <div className="user-area">
            <NotificationBell isAdmin={user.role === 'admin'} />
            <AccountMenu user={user} />
          </div>
        </div>
      </header>

      {user.role !== 'admin' && /^\/(agenda|cuenta)(\/|$)/.test(pathname) && (
        <ClosingStrip approved={user.status === 'aprobado'} />
      )}

      <main className="container enter" key={pathname}>
        <ToTop />
        <Outlet />
      </main>

      {nav.length > 0 && (
        <nav className="tabbar" aria-label="Secciones">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `tab${isActive ? ' active' : ''}`}
            >
              <span className="tab-ico">
                <Icon name={item.icon} size={22} />
                {count(item) > 0 && <span className="nav-count">{count(item)}</span>}
              </span>
              {item.label}
            </NavLink>
          ))}
        </nav>
      )}
    </WriterContext>
  );
}
