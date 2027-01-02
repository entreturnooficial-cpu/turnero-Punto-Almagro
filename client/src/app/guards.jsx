import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '../features/auth/index.js';
import { PageLoader, ErrorState } from '../shared/ui/feedback.jsx';
import { previewAs } from '../shared/preview.js';
import { homeFor } from './navigation.js';

/** Espera a saber quién es el usuario antes de decidir a dónde va. */
function useResolvedSession() {
  const session = useSession();
  if (session.isLoading) return { state: 'loading' };
  if (session.error) return { state: 'error', session };
  return { state: 'ready', user: session.user };
}

function Pending({ result }) {
  if (result.state === 'loading') return <PageLoader />;
  return (
    <main className="container">
      <ErrorState error={result.session.error} onRetry={result.session.refetch} />
    </main>
  );
}

/** Solo con sesión. Sin sesión, a /ingresar (y después vuelve a donde quería ir, salvo que haya salido a propósito). */
export function RequireAuth() {
  const result = useResolvedSession();
  const location = useLocation();
  const qc = useQueryClient();
  // Si estaba adentro y ya no, se le venció: a veces se sabe al volver a la pestaña, sin que nada dé error.
  const [wasIn, setWasIn] = useState(false);
  if (result.user && !wasIn) setWasIn(true);
  if (result.state !== 'ready') return <Pending result={result} />;
  if (!result.user) {
    previewAs(null); // venció la sesión de la administradora: que al ingresar entre a su panel
    const end = qc.getQueryData(['session-end']);
    const state =
      end === 'salio'
        ? null
        : {
            from: location.pathname + location.search,
            expired: wasIn || end === 'vencida',
            password: end === 'clave', // justo la estaba cambiando (useChangePassword)
          };
    return <Navigate to="/ingresar" replace state={state} />;
  }
  return <Outlet />;
}

/** Solo para un rol; el resto va a su inicio. */
export function RequireRole({ role }) {
  const { user } = useSession();
  if (user?.role !== role) return <Navigate to={homeFor(user)} replace />;
  return <Outlet />;
}

/**
 * Inquilinos con la cuenta aprobada (RN01). Si no, la pantalla de estado de la cuenta. orSuspended: también la
 * suspendida, para lo que ya reservó: no puede reservar más, pero sí ver sus turnos, cancelarlos y pagar lo que debe.
 */
export function RequireApproved({ orSuspended = false }) {
  const { user } = useSession();
  const ok = user?.status === 'aprobado' || (orSuspended && user?.status === 'suspendido');
  if (user?.role === 'tenant' && !ok) return <Navigate to="/cuenta" replace />;
  return <Outlet />;
}

/** Pantallas públicas (ingresar, registrarse): si ya hay sesión, al inicio o a donde quería ir. */
export function PublicOnly() {
  const result = useResolvedSession();
  const location = useLocation();
  if (result.state !== 'ready') return <Pending result={result} />;
  // Al ingresar vuelve a la página que quería ver (si la mandaron a /ingresar desde ahí).
  if (result.user) return <Navigate to={location.state?.from ?? homeFor(result.user)} replace />;
  return <Outlet />;
}

export function HomeRedirect() {
  const result = useResolvedSession();
  if (result.state !== 'ready') return <Pending result={result} />;
  return <Navigate to={homeFor(result.user)} replace />;
}
