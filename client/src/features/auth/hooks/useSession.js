import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  return { user: query.data ?? null, isLoading: query.isPending, error: query.error, refetch: query.refetch };
}

/** Al cambiar de usuario se descarta todo lo cacheado del anterior. */
function useSetSession() {
  const qc = useQueryClient();
  return (user) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
    qc.setQueryData(SESSION_KEY, user);
  };
}

export function useLogin() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: authApi.login, onSuccess: setSession });
}

/** Entrar con el pase que da el alta o «Iniciar sesión» de Entreturno. */
export function useEnterWithPass() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: authApi.enter, onSuccess: setSession });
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

export function useLogout() {
  const setSession = useSetSession();
  return useMutation({ mutationFn: authApi.logout, onSettled: () => setSession(null) });
}
