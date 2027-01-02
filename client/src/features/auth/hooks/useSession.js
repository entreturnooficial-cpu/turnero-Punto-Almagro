import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionKeyChanged } from '../../../shared/api/client.js';
import { useToast } from '../../../shared/ui/useToast.js';
import { authApi } from '../api/auth.api.js';

export const SESSION_KEY = ['session'];
/** Lo que se está guardando desde «Tu cuenta» (useSaveAccount). */
export const SAVING = ['account'];
/**
 * Guardar y salir van de a uno: si toca «Salir» mientras se guarda, sale recién cuando eso contestó. La contraseña contesta con
 * otra cookie: si llegaba después de salir, la página volvía a entrar sola y la sesión quedaba abierta.
 */
const ONE_AT_A_TIME = { id: 'account' };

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
if (others)
  others.onmessage = ({ data }) => {
    // Cambió la contraseña: la cookie nueva es la misma para todas, así que cada una sigue donde estaba. Salvo que justo haya
    // pedido algo con la de antes y la hayan mandado a ingresar: al abrirse de nuevo, vuelve.
    if (data === 'clave') sessionKeyChanged();
    if (data !== 'clave' || window.location.pathname === '/ingresar') window.location.reload();
  };

/** Quién es, según lo último que contestó la API. Si se lo estaba preguntando, esa respuesta ya es vieja. */
function keepUser(qc, user) {
  qc.cancelQueries({ queryKey: SESSION_KEY });
  qc.setQueryData(SESSION_KEY, user);
}

/** Al cambiar de usuario se descarta todo lo cacheado del anterior. */
function useSetSession() {
  const qc = useQueryClient();
  return (user) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
    if (!user) qc.setQueryData(['session-end'], 'salio'); // guards.jsx
    keepUser(qc, user);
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

/**
 * Guardar algo desde «Tu cuenta»: la sesión sigue, con los datos nuevos. Si no se pudo lo dice la ventana, que muestra el error;
 * si ya la cerró, un aviso: si no, creería que quedó guardado.
 */
function useSaveAccount(mutationFn, done, { onSaved, onExpired } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  return useMutation({
    mutationKey: SAVING,
    scope: ONE_AT_A_TIME,
    mutationFn,
    onSuccess: (user) => {
      onSaved?.();
      keepUser(qc, user);
      toast(done);
    },
    onError: (err) => {
      if (err.status === 401 && onExpired) onExpired();
      else if (!isOpen.current) toast(err.message, { kind: 'error' });
    },
  });
}

/** El teléfono o el domicilio fiscal. */
export const useUpdateProfile = () => useSaveAccount(authApi.updateMe, 'Listo: guardamos tus datos.');

/** Se pudo haber cambiado y perderse la respuesta: entonces este navegador queda afuera, y se entra con la nueva. */
const NO_ANSWER =
  'No tuvimos respuesta. Probá de nuevo y, si te pide ingresar, usá la contraseña nueva: es que se llegó a cambiar.';
const changePassword = (data) =>
  authApi.changePassword(data).catch((err) => {
    if (err.code === 'NETWORK' || err.status >= 500) err.message = NO_ANSWER;
    throw err;
  });

/** La contraseña: se cierran las sesiones de los otros dispositivos. Esta sigue, con la cookie nueva. */
export function useChangePassword() {
  const qc = useQueryClient();
  return useSaveAccount(changePassword, 'Listo: tu contraseña quedó cambiada.', {
    onSaved: () => {
      sessionKeyChanged();
      others?.postMessage('clave');
    },
    // Casi siempre es que se cambió, se cortó antes de que llegara la respuesta y el navegador mandó el pedido otra vez, solo,
    // con la cookie de antes. Cae en Ingresar, que le dice cuál probar (guards.jsx y LoginPage.jsx).
    onExpired: () => qc.setQueryData(['session-end'], 'clave'),
  });
}

/** Si no se pudo cerrar, no se muestra como si hubiera salido: en una compu compartida quedaría abierta. */
export function useLogout() {
  const setSession = useSetSession();
  const toast = useToast();
  return useMutation({
    scope: ONE_AT_A_TIME,
    mutationFn: authApi.logout,
    onSuccess: () => setSession(null),
    onError: () => toast('No pudimos cerrar la sesión. Probá de nuevo.', { kind: 'error' }),
  });
}
