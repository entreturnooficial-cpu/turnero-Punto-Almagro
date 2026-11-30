import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

/** Si la API responde 401 (la sesión venció), se borra la sesión y los guards mandan a ingresar. */
function onError(err) {
  if (err?.status === 401) queryClient.setQueryData(['session'], null);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Solo reintenta fallas de red o del servidor, no errores de permiso o de datos.
      retry: (count, err) => count < 2 && (!err?.status || err.status >= 500),
    },
    mutations: { retry: false },
  },
});
