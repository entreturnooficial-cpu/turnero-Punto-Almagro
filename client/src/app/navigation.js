/** Secciones de cada rol (las mismas pestañas que la demo). */
export const NAV = {
  tenant: [
    { to: '/agenda', label: 'Reservar', icon: 'calendar' },
    { to: '/mis-reservas', label: 'Mis reservas', icon: 'list' },
    { to: '/equipos', label: 'Equipos', icon: 'machine' },
    { to: '/reglamento', label: 'Reglamento', icon: 'book' },
  ],
  admin: [
    { to: '/admin/agenda', label: 'Agenda', icon: 'calendar' },
    { to: '/admin/pagos', label: 'Pagos', icon: 'wallet' },
    { to: '/admin/profesionales', label: 'Profesionales', icon: 'users', badge: 'pendingUsers' },
    { to: '/admin/resumen', label: 'Resumen', icon: 'chart' },
    { to: '/admin/facturacion', label: 'Facturación', icon: 'receipt' },
    { to: '/admin/ajustes', label: 'Ajustes', icon: 'sliders' },
  ],
};

/** Las secciones de cada uno. Con la cuenta suspendida, solo lo que ya reservó; sin aprobar, ninguna. */
export function navFor(user) {
  if (user.role === 'admin' || user.status === 'aprobado') return NAV[user.role];
  return user.status === 'suspendido' ? NAV.tenant.filter((item) => item.to === '/mis-reservas') : [];
}

/** A dónde va cada usuario al entrar. */
export function homeFor(user) {
  if (!user) return '/ingresar';
  if (user.role === 'admin') return '/admin/agenda';
  return user.status === 'aprobado' ? '/agenda' : '/cuenta';
}
