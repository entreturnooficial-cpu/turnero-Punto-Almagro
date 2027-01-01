import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

/** Si la API responde 401 (la sesión venció), se borra la sesión y los guards mandan a ingresar, diciendo por qué. */
function onError(err) {
  if (err?.status !== 401) return;
  if (queryClient.getQueryData(['session'])) queryClient.setQueryData(['session-end'], 'vencida');
  queryClient.setQueryData(['session'], null);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  // networkMode 'always': sin conexión, lo que se toca falla enseguida y se dice. Si no, queda en pausa con el botón
  // girando y se manda solo cuando vuelve la señal, aunque ya se haya cerrado la ventana: un turno se cancelaba «solo».
  defaultOptions: {
    queries: {
      networkMode: 'always',
      refetchOnReconnect: true,
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Solo reintenta fallas de red o del servidor, no errores de permiso o de datos.
      retry: (count, err) => count < 2 && (!err?.status || err.status >= 500),
    },
    mutations: { networkMode: 'always', retry: false },
  },
});
