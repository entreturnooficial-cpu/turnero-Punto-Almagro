import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../../shared/ui/useToast.js';
import { authApi } from '../api/auth.api.js';

export const SESSION_KEY = ['session'];

/**
 * Usuario de la sesión actual (null si no hay). La sesión vive en una cookie httpOnly:
 * el front solo pregunta /auth/session.
 */
export function useSession() {
  const query = useQuery({
    queryKey: SESSION_KEY,
    queryFn: authApi.session,
    staleTime: 5 * 60_000,
  });
  // Si ya se sabía quién es y falla al volver a preguntar (un corte corto de señal), sigue todo como estaba.
  const error = query.data === undefined ? query.error : null;
  return { user: query.data ?? null, isLoading: query.isPending, error, refetch: query.refetch };
}

/** Las otras pestañas de este navegador: la sesión es una sola, así que al cambiar en una se abren de nuevo las demás. */
const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('punto-almagro-sesion');
others?.unref?.(); // en los tests, que no deje el proceso esperando
if (others) others.onmessage = () => window.location.reload();

/** Al cambiar de usuario se descarta todo lo cacheado del anterior. */
function useSetSession() {
  const qc = useQueryClient();
  return (user) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
    if (!user) qc.setQueryData(['session-end'], 'salio'); // guards.jsx
    qc.setQueryData(SESSION_KEY, user);
    others?.postMessage('cambio');
  };
}

export function useLogin() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: authApi.login, onSuccess: setSession });
}

/** Pedir acceso: crea la cuenta pero no entra hasta confirmar el mail. */
export function useRegister() {
  return useMutation({ mutationFn: authApi.register });
}

/** El link del mail: confirma la cuenta y deja entrar. */
export function useConfirmEmail() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: authApi.confirm, onSuccess: setSession });
}

export function useResendConfirmation() {
  return useMutation({ mutationFn: authApi.resend });
}

export function useResetPassword() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: authApi.reset, onSuccess: setSession });
}

export function useForgotPassword() {
  return useMutation({ mutationFn: authApi.forgot });
}

/** Si no se pudo cerrar, no se muestra como si hubiera salido: en una compu compartida quedaría abierta. */
export function useLogout() {
  const setSession = useSetSession();
  const toast = useToast();
  return useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => setSession(null),
    onError: () => toast('No pudimos cerrar la sesión. Probá de nuevo.', { kind: 'error' }),
  });
}
